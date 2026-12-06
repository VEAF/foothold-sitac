import csv
import logging
import re
from collections.abc import Iterator
from datetime import datetime
from io import StringIO
from pathlib import Path
from typing import Any

from lupa import LuaRuntime  # type: ignore[import-untyped]
from pydantic import BaseModel, Field, field_validator, model_validator

from foothold_sitac.config import get_config

logger = logging.getLogger(__name__)


class ConfigError(Exception): ...


class Position(BaseModel):
    latitude: float
    longitude: float
    altitude: int | None = None  # not used anymore


class VeafZone(BaseModel):
    """What a VEAF dynamic campaign says of a zone, beyond what Foothold has.

    The garrison is a count only: the campaign hides its composition until the zone is reconnoitred.
    """

    kind: str
    waypoint: int | None = None
    garrison_alive: int | None = None
    garrison_total: int | None = None
    capture_side: str | None = None
    capture_seconds: float | None = None
    structures_standing: int | None = None
    structures_total: int | None = None
    awake: bool = True


class Zone(BaseModel):
    upgrades_used: int = Field(alias="upgradesUsed")
    side: int
    active: bool
    destroyed: dict[int, str] | list[str] | dict[Any, Any]
    extra_upgrade: dict[Any, Any] = Field(alias="extraUpgrade")
    remaining_units: dict[int, dict[int, str]] | dict[Any, Any] = Field(alias="remainingUnits")
    first_capture_by_red: bool = Field(alias="firstCaptureByRed")
    level: int
    wasBlue: bool = False  # dropped from recent Foothold persistence files
    triggers: dict[str, int]
    position: Position = Field(alias="lat_long")
    hidden: bool = False
    flavor_text: str | None = Field(alias="flavorText", default=None)
    veaf: VeafZone | None = None

    @property
    def side_color(self) -> str:
        if not self.active:
            return "darkgray"
        if self.side == 1:
            return "red"
        elif self.side == 2:
            return "blue"
        return "lightgray"

    @property
    def side_str(self) -> str:
        if not self.active:
            return "disabled"
        if self.side == 1:
            return "red"
        elif self.side == 2:
            return "blue"
        return "neutral"

    @property
    def total_units(self) -> int:
        if self.veaf is not None:
            return self.veaf.garrison_alive or 0
        return sum([len(group_units) for group_units in self.remaining_units.values()])

    @property
    def unit_groups(self) -> list[dict[str, Any]]:
        groups = []
        for group_id, units_dict in sorted(self.remaining_units.items()):
            unit_counts: dict[str, int] = {}
            for unit_name in units_dict.values():
                unit_counts[unit_name] = unit_counts.get(unit_name, 0) + 1
            groups.append({"group_id": group_id, "units": unit_counts})
        return groups


class Mission(BaseModel):
    is_escort_mission: bool = Field(alias="isEscortMission")
    description: str
    title: str
    is_running: bool = Field(alias="isRunning")
    # VEAF dynamic campaigns only: a task's kind, the zone it points at, and its reward in credits
    kind: str | None = None
    zone: str | None = None
    reward: float | None = None


class Connection(BaseModel):
    from_zone: str = Field(alias="from")
    to_zone: str = Field(alias="to")


class Player(BaseModel):
    coalition: str
    unit_type: str = Field(alias="unitType")
    player_name: str = Field(alias="playerName")
    latitude: float
    longitude: float
    altitude: float | None = None

    @property
    def side_color(self) -> str:
        if self.coalition == "red":
            return "red"
        elif self.coalition == "blue":
            return "blue"
        return "gray"


class EjectedPilot(BaseModel):
    player_name: str = Field(alias="playerName")
    latitude: float
    longitude: float
    altitude: float = 0
    lost_credits: float = Field(alias="lostCredits", default=0)


class PlayerStats(BaseModel):
    air: int = Field(alias="Air", default=0)
    SAM: int = Field(alias="SAM", default=0)
    points: float = Field(alias="Points", default=0)
    deaths: int = Field(alias="Deaths", default=0)
    zone_capture: int = Field(alias="Zone capture", default=0)
    zone_upgrade: int = Field(alias="Zone upgrade", default=0)
    CAS_mission: int = Field(alias="CAS mission", default=0)
    points_spent: int = Field(alias="Points spent", default=0)
    infantry: int = Field(alias="Infantry", default=0)
    ground_units: int = Field(alias="Ground Units", default=0)
    helo: int = Field(alias="Helo", default=0)
    structure: int = Field(alias="Structure", default=0)
    CAP_mission: int = Field(alias="CAP mission", default=0)
    recon_mission: int = Field(alias="Recon mission", default=0)
    pilot_rescue: int = Field(alias="Pilot Rescue", default=0)
    flight_time: float = Field(alias="Flight time", default=0)
    warehouse_delivery: int = Field(alias="Warehouse delivery", default=0)
    bomb_runway: int = Field(alias="Bomb runway", default=0)
    intercept_cargo_plane: int = Field(alias="Intercept cargo plane", default=0)

    @property
    def lives(self) -> int:
        return self.deaths + 1


PLAYER_STATS_IDENTITY_VERSION = 1


def _is_identity_entry(entry: Any) -> bool:
    """An identity entry nests the figures under `stats`, next to an optional `name`."""
    return (
        isinstance(entry, dict) and isinstance(entry.get("stats", {}), dict) and ("stats" in entry or "name" in entry)
    )


def normalize_player_stats(player_stats: dict[Any, Any], identity_version: Any) -> dict[str, Any]:
    """Return player stats keyed by player name, whatever the persistence format.

    Legacy format (no `playerStatsIdentityVersion` marker) is keyed by player name,
    figures directly inside, and is returned unchanged.

    Identity format (`playerStatsIdentityVersion = 1`) is keyed by the DCS player
    identifier, with `name` and `stats` nested. The displayed key is `name`, or the
    identifier when the name is missing or blank. Entries are processed by ascending
    identifier, so that when several identifiers share a name the lowest one keeps it
    and the others get a deterministic ` (2)`, ` (3)`... suffix, skipping any name
    a real player already bears: no player overwrites another.

    An unknown marker version is read entry by entry from the shape of each entry.
    """
    if identity_version is None:
        return player_stats

    if identity_version != PLAYER_STATS_IDENTITY_VERSION:
        logger.warning("Unknown playerStatsIdentityVersion %r, reading player stats by entry shape", identity_version)

    named: list[tuple[str, Any]] = []
    for identifier in sorted(player_stats, key=str):
        entry = player_stats[identifier]
        if not _is_identity_entry(entry):
            named.append((str(identifier), entry))
            continue
        raw_name = entry.get("name")
        name = raw_name.strip() if isinstance(raw_name, str) and raw_name.strip() else str(identifier)
        named.append((name, entry.get("stats", {})))

    # First pass: every distinct name goes to its lowest identifier. Second pass:
    # homonyms get a suffix that never takes a name a real player already bears.
    result: dict[str, Any] = {}
    homonyms: list[tuple[str, Any]] = []
    for name, stats in named:
        if name in result:
            homonyms.append((name, stats))
        else:
            result[name] = stats
    for name, stats in homonyms:
        rank = 2
        while f"{name} ({rank})" in result:
            rank += 1
        result[f"{name} ({rank})"] = stats
    return result


class Accounts(BaseModel):
    red: float = 0
    blue: float = 0


class WeatherInfo(BaseModel):
    wind_direction: float = Field(alias="windDirection", default=0)
    wind_speed: float = Field(alias="windSpeed", default=0)
    temperature: float = Field(alias="temperature", default=0)
    pressure: float = Field(alias="pressure", default=0)
    cloud_base: float = Field(alias="cloudBase", default=0)
    cloud_density: int = Field(alias="cloudDensity", default=0)
    fog_visibility: float = Field(alias="fogVisibility", default=0)


class Farp(BaseModel):
    name: str
    latitude: float
    longitude: float


class SupportAircraft(BaseModel):
    """A VEAF dynamic campaign's AWACS or tanker, where it flies now (Foothold saves its tankers' settings only)."""

    name: str
    # awacs, tanker_boom, tanker_basket, tanker_both, or tanker when how it refuels is unknown
    kind: str | None = None
    side: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    altitude: float | None = None
    frequency: float | None = None  # MHz
    tacan: str | None = None
    alive: bool = True


class Convoy(BaseModel):
    """A VEAF campaign's assault convoy on the road."""

    side: str
    from_zone: str
    to_zone: str
    units: int


Point = tuple[float, float]


class TerritoryCell(BaseModel):
    """A VEAF campaign zone's cell of territory: its owner and its outline, as (lat, lon) points."""

    zone: str
    owner: str
    polygon: list[Point]


class Sitac(BaseModel):
    updated_at: datetime
    zones: dict[str, Zone]
    player_stats: dict[str, PlayerStats] = Field(alias="playerStats")
    missions: list[Mission] = Field(default_factory=list)
    connections: list[Connection] = Field(default_factory=list)
    players: list[Player] = Field(default_factory=list)
    ejected_pilots: list[EjectedPilot] = Field(alias="ejectedPilots", default_factory=list)
    accounts: Accounts = Field(default_factory=Accounts)
    weather_info: WeatherInfo | None = Field(alias="weatherInfo", default=None)
    farps: list[Farp] = Field(default_factory=list)
    # "foothold", or "veaf" for a VEAF dynamic campaign (see veaf_campaign.py)
    source: str = "foothold"
    campaign_name: str | None = None
    theatre: str | None = None
    convoys: list[Convoy] = Field(default_factory=list)
    # VEAF dynamic campaigns only: the territory borders as the F10 map draws them
    front: list[tuple[Point, Point]] = Field(default_factory=list)
    territory: list[TerritoryCell] = Field(default_factory=list)
    resources: Accounts | None = None
    support: list[SupportAircraft] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def normalize_player_stats_format(cls, data: Any) -> Any:
        """Read both playerStats formats (see normalize_player_stats)."""
        if isinstance(data, dict) and isinstance(data.get("playerStats"), dict):
            data = {
                **data,
                "playerStats": normalize_player_stats(data["playerStats"], data.get("playerStatsIdentityVersion")),
            }
        return data

    @field_validator("accounts", mode="before")
    @classmethod
    def convert_accounts(cls, v: Any) -> dict[str, float]:
        """Convert Lua accounts table {1: red_credits, 2: blue_credits} to dict."""
        if v is None:
            return {"red": 0, "blue": 0}
        if isinstance(v, dict):
            return {"red": v.get(1, 0), "blue": v.get(2, 0)}
        return {"red": 0, "blue": 0}

    @field_validator("missions", "connections", "players", "ejected_pilots", mode="before")
    @classmethod
    def convert_lua_table_to_list(cls, v: Any) -> list[Any]:
        """Convert Lua table (dict with numeric keys) to list."""
        if v is None:
            return []
        if isinstance(v, dict):
            return list(v.values())
        return list(v) if not isinstance(v, list) else v

    @property
    def campaign_progress(self) -> float:
        """Return the campaign progress percentage (0-100).

        Progress is calculated as:
        blue_zones / (blue_zones + red_zones) * 100

        Hidden zones (hidden=True) and inactive zones (active=False) are
        excluded. Neutral zones (side=0) are ignored.
        """
        visible_zones = [z for z in self.zones.values() if not z.hidden and z.active]
        if not visible_zones:
            return 0.0
        blue_zones = sum(1 for z in visible_zones if z.side == 2)
        red_zones = sum(1 for z in visible_zones if z.side == 1)
        total_contested = blue_zones + red_zones
        if total_contested == 0:
            return 0.0
        return blue_zones / total_contested * 100


def _parse_dms(text: str) -> Position | None:
    regex = r"([NS])\s*(\d+)[°]\s*(\d+)[''′]\s*([\d.]+)[\"\"″]?\s*([EW])\s*(\d+)[°]\s*(\d+)[''′]\s*([\d.]+)[\"\"″]?"
    match = re.search(regex, text, re.IGNORECASE)
    if not match:
        return None
    lat = float(match.group(2)) + float(match.group(3)) / 60 + float(match.group(4)) / 3600
    if match.group(1).upper() == "S":
        lat = -lat
    lon = float(match.group(6)) + float(match.group(7)) / 60 + float(match.group(8)) / 3600
    if match.group(5).upper() == "W":
        lon = -lon
    return Position(latitude=lat, longitude=lon)


def _parse_ddm(text: str) -> Position | None:
    regex = r"([NS])\s*(\d+)[°]\s*(\d+\.\d+)[''′]\s*([EW])\s*(\d+)[°]\s*(\d+\.\d+)[''′]"
    match = re.search(regex, text, re.IGNORECASE)
    if not match:
        return None
    lat = float(match.group(2)) + float(match.group(3)) / 60
    if match.group(1).upper() == "S":
        lat = -lat
    lon = float(match.group(5)) + float(match.group(6)) / 60
    if match.group(4).upper() == "W":
        lon = -lon
    return Position(latitude=lat, longitude=lon)


def _parse_decimal(text: str) -> Position | None:
    regex = r"(-?\d+\.?\d*)[,\s]+(-?\d+\.?\d*)"
    match = re.search(regex, text)
    if not match:
        return None
    lat, lon = float(match.group(1)), float(match.group(2))
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    return Position(latitude=lat, longitude=lon)


def parse_coordinates_from_text(text: str) -> Position | None:
    """Extract the first valid lat/lon coordinates from a text string.

    Supports DMS, DDM, and decimal formats. Returns None if no coordinates found.
    """
    return _parse_dms(text) or _parse_ddm(text) or _parse_decimal(text)


def _detect_theater_from_sitac(sitac: "Sitac") -> str | None:
    """Detect DCS theater from zone coordinates."""
    from foothold_sitac.dcs_coordinates import detect_theater

    if not sitac.zones:
        return None

    lats = [z.position.latitude for z in sitac.zones.values() if z.position]
    lons = [z.position.longitude for z in sitac.zones.values() if z.position]
    if not lats or not lons:
        return None

    return detect_theater(sum(lats) / len(lats), sum(lons) / len(lons))


# Lat/lon columns appended to legacy ``seq;name;x;z`` rows by recent CTLD versions:
# ``seq;name;x;z;;latitude;longitude;elevation;``
LEGACY_LATITUDE_INDEX = 5
LEGACY_LONGITUDE_INDEX = 6


def load_farps(mission_path: Path, theater: str | None = None) -> list[Farp]:
    """Load CTLD FARP positions from the CSV file alongside the mission Lua file.

    Two CSV formats are supported; the first line is inspected to choose one.

    New format (preferred) has a column header containing ``latitude`` and
    ``longitude``; coordinates are read directly and no theater is needed::

        seq;name;x;y;zell;latitude;longitude;
        3;CTLD FARP Paris;239626.78;455.45;;35.417973;44.208750;

    Legacy format has a ``FARP COORDINATES`` title line, then positional
    ``seq;name;x;z`` rows. Recent CTLD versions append lat/lon to those rows,
    and those columns are used when present::

        FARP COORDINATES
        1;CTLD FARP Berlin;-86582.570313;576458.312500;;44.044403;41.436664;0;

    Legacy rows without usable lat/lon columns fall back to converting ``x``/``z``
    via the theater projection; when ``theater`` is ``None`` they are skipped.
    """
    csv_path = mission_path.parent / f"{mission_path.stem}_CTLD_FARPS.csv"
    if not csv_path.is_file():
        return []

    with open(csv_path, encoding="utf-8-sig") as f:
        content = f.read()

    lines = content.strip().split("\n")
    if len(lines) <= 1:
        return []

    header_tokens = [token.strip().lower() for token in lines[0].split(";")]
    data_rows = csv.reader(StringIO("\n".join(lines[1:])), delimiter=";")

    if "latitude" in header_tokens and "longitude" in header_tokens:
        return _parse_latlon_farps(data_rows, header_tokens)
    return _parse_legacy_farps(data_rows, theater)


def _parse_latlon_farps(rows: Iterator[list[str]], header_tokens: list[str]) -> list[Farp]:
    """Parse new-format rows that carry direct latitude/longitude columns."""
    lat_idx = header_tokens.index("latitude")
    lon_idx = header_tokens.index("longitude")
    name_idx = header_tokens.index("name") if "name" in header_tokens else 1

    farps: list[Farp] = []
    for row in rows:
        if len(row) <= max(lat_idx, lon_idx, name_idx):
            continue
        try:
            lat, lon = float(row[lat_idx]), float(row[lon_idx])
        except ValueError:
            continue
        farps.append(Farp(name=row[name_idx].strip(), latitude=lat, longitude=lon))
    return farps


def _parse_legacy_farps(rows: Iterator[list[str]], theater: str | None) -> list[Farp]:
    """Parse legacy positional rows (seq;name;x;z), preferring appended lat/lon columns."""
    farps: list[Farp] = []
    for row in rows:
        if len(row) < 4:
            continue
        position = _legacy_row_latlon(row)
        if position is None:
            position = _legacy_row_projection(row, theater)
        if position is None:
            continue
        lat, lon = position
        farps.append(Farp(name=row[1].strip(), latitude=lat, longitude=lon))
    return farps


def _legacy_row_latlon(row: list[str]) -> tuple[float, float] | None:
    """Read the lat/lon columns recent CTLD versions append to legacy rows, when usable."""
    if len(row) <= LEGACY_LONGITUDE_INDEX:
        return None
    try:
        lat = float(row[LEGACY_LATITUDE_INDEX])
        lon = float(row[LEGACY_LONGITUDE_INDEX])
    except ValueError:
        return None
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        return None
    return lat, lon


def _legacy_row_projection(row: list[str], theater: str | None) -> tuple[float, float] | None:
    """Convert the positional x/z columns, which requires a detected theater."""
    if theater is None:
        return None

    from foothold_sitac.dcs_coordinates import dcs_to_latlon

    try:
        dcs_x, dcs_z = float(row[2]), float(row[3])
    except ValueError:
        return None
    return dcs_to_latlon(dcs_x, dcs_z, theater)


def lua_to_dict(lua_table: Any) -> dict[Any, Any] | None:
    if lua_table is None:
        return None
    result: dict[Any, Any] = {}
    for k, v in lua_table.items():
        if hasattr(v, "items"):
            v = lua_to_dict(v)
        result[k] = v
    return result


def load_sitac(file: Path) -> Sitac:
    lua = LuaRuntime(unpack_returned_tuples=True)

    with open(file.absolute(), "r", encoding="utf-8") as f:
        lua_code = f.read()

    lua.execute(lua_code)

    zone_persistance = lua.globals().zonePersistance
    zone_persistance_dict = lua_to_dict(zone_persistance)

    identity_version = zone_persistance_dict.get("playerStatsIdentityVersion")  # type: ignore[union-attr]
    if identity_version is not None:
        if isinstance(identity_version, bool) or identity_version != 1:
            raise ValueError(f"Unsupported playerStatsIdentityVersion: {identity_version!r}")

        # Keep the name-keyed view used by rankings, player pages and the API.
        # Sort identities so Lua table iteration cannot shuffle duplicate names.
        entries: list[tuple[str, dict[str, Any]]] = []
        player_stats_table = zone_persistance_dict.get("playerStats")  # type: ignore[union-attr]
        if not isinstance(player_stats_table, dict):
            raise ValueError("Invalid playerStats: expected a dictionary")
        for _, record in sorted(player_stats_table.items()):
            if (
                not isinstance(record, dict)
                or not isinstance(record.get("name"), str)
                or not record["name"]
                or not isinstance(record.get("stats"), dict)
            ):
                raise ValueError("Invalid UCID playerStats record: expected a non-empty name and a stats table")
            entries.append((record["name"], record["stats"]))
        entries.extend(sorted(zone_persistance_dict.get("legacyPlayerStats", {}).items()))  # type: ignore[union-attr]

        # Never merge histories or let an alias overwrite another player's name.
        reserved_names = {name for name, _ in entries}
        player_stats: dict[str, dict[str, Any]] = {}
        for name, stats in entries:
            display_name = name
            suffix = 2
            if display_name in player_stats:
                display_name = f"{name} ({suffix})"
                while display_name in reserved_names or display_name in player_stats:
                    suffix += 1
                    display_name = f"{name} ({suffix})"
            player_stats[display_name] = stats
        zone_persistance_dict["playerStats"] = player_stats  # type: ignore[index]

    # Merge zonesDetails into zones (new format support)
    # In new format, flavorText is stored in zonesDetails instead of directly in zones
    zones_details = zone_persistance_dict.get("zonesDetails", {})  # type: ignore[union-attr]
    if zones_details and "zones" in zone_persistance_dict:  # type: ignore[operator]
        for zone_name, details in zones_details.items():
            if zone_name in zone_persistance_dict["zones"]:  # type: ignore[index]
                zone_persistance_dict["zones"][zone_name].update(details)  # type: ignore[index]

    sitac = Sitac(
        **zone_persistance_dict,  # type: ignore[arg-type]
        updated_at=datetime.fromtimestamp(file.stat().st_mtime),
    )

    # Always attempt to load FARPs: the new CSV format carries lat/lon directly,
    # so FARPs must load even when the theater cannot be auto-detected. The theater
    # is only needed as a fallback to convert legacy x/z coordinates.
    theater = _detect_theater_from_sitac(sitac)
    sitac.farps = load_farps(file, theater)

    return sitac


def detect_foothold_mission_path(server_name: str) -> Path | None:
    file_status = get_foothold_server_status_path(server_name)

    if not file_status.is_file():
        return None

    with open(file_status) as f:
        mission_file_path = Path(f.readline().strip())

    print(mission_file_path)
    return mission_file_path


def is_plain_server_name(server_name: str) -> bool:
    """A server name is a single directory name: no separator, no drive, no `.` or `..`."""
    return (
        bool(server_name)
        and server_name not in (".", "..")
        and not any(char in server_name for char in "/\\:")
        and Path(server_name).parts == (server_name,)
    )


def get_server_path_by_name(server_name: str) -> Path:
    if not is_plain_server_name(server_name):
        raise ValueError(f"invalid server name {server_name!r}")
    return Path(get_config().dcs.saved_games) / server_name


def get_foothold_server_saves_path(server_name: str) -> Path:
    return get_server_path_by_name(server_name) / "Missions" / "Saves"


def get_foothold_server_status_path(server_name: str) -> Path:
    return get_foothold_server_saves_path(server_name) / "foothold.status"


def is_foothold_path(server_name: str) -> bool:
    """Check if server_name (directory in DCS Saved Games) is a Foothold server path"""

    path = get_foothold_server_status_path(server_name)

    return path.is_file()


def list_servers() -> list[str]:
    base_path = Path(get_config().dcs.saved_games)

    if not base_path.is_dir():
        raise ConfigError(f"config:dcs.saved_games '{get_config().dcs.saved_games}' is not a valid dir")

    from foothold_sitac.veaf_campaign import list_campaigns

    servers: list[str] = []
    for file in base_path.iterdir():
        if file.name.startswith(".") or not file.is_dir():
            continue
        if is_foothold_path(file.name):
            servers.append(file.name)
        # a VEAF dynamic campaign is listed next to the server's Foothold mission, as `<server>@<campaign>`
        servers.extend(list_campaigns(file.name))
    return sorted(servers)


def get_sitac_range(sitac: Sitac) -> tuple[Position, Position]:
    if not sitac.zones:
        raise ValueError("sitac without zones")
    first_zone = sitac.zones[next(iter(sitac.zones))]

    min_lat, max_lat = first_zone.position.latitude, first_zone.position.latitude
    min_long, max_long = first_zone.position.longitude, first_zone.position.longitude

    for zone in sitac.zones.values():
        min_lat, max_lat = (
            min(min_lat, zone.position.latitude),
            max(max_lat, zone.position.latitude),
        )
        min_long, max_long = (
            min(min_long, zone.position.longitude),
            max(max_long, zone.position.longitude),
        )

    return Position(latitude=min_lat, longitude=min_long), Position(latitude=max_lat, longitude=max_long)


def get_sitac_center(sitac: Sitac) -> Position:
    min_pos, max_pos = get_sitac_range(sitac)

    return Position(
        latitude=(max_pos.latitude + min_pos.latitude) / 2,
        longitude=(max_pos.longitude + min_pos.longitude) / 2,
    )
