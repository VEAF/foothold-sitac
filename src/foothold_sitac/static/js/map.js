/* Map JS - Leaflet map initialization and zone/player management */

// Global variables (to be set by the page)
var map_center = null;
var map_options = null;
var map = null;

// Server dropdown toggle
function toggleServerDropdown() {
    var dropdown = document.querySelector('.navbar-brand-dropdown');
    dropdown.classList.toggle('open');
}

// Burger menu toggle
function toggleBurgerMenu() {
    var container = document.querySelector('.navbar-burger-dropdown');
    if (container) {
        container.classList.toggle('open');
    }
}

// Close dropdowns when clicking outside
document.addEventListener('click', function(e) {
    var dropdown = document.querySelector('.navbar-brand-dropdown');
    if (dropdown && !dropdown.contains(e.target)) {
        dropdown.classList.remove('open');
    }
    var burger = document.querySelector('.navbar-burger-dropdown');
    if (burger && !burger.contains(e.target)) {
        burger.classList.remove('open');
    }
});

// Layer groups
var connectionsLayer = null;
var zonesLayer = null;
var playersLayer = null;
var labelsLayer = null;
var ejectionsLayer = null;
var markpointsLayer = null;
var missionsLayer = null;
var farpsLayer = null;
var convoysLayer = null;
var supportLayer = null;
var territoryLayer = null;
var frontLayer = null;
var layersControl = null;
var baseLayersForControl = {};

// Data arrays
var zonesData = [];
var connectionsData = [];
var playersData = [];
var ejectionsData = [];
var markpointsData = [];
var missionsData = [];
var farpsData = [];
var convoysData = [];
var supportData = [];
var territoryData = [];
var frontData = [];

// Freshness widget state (REFRESH_INTERVAL is set by the page from config)
var REFRESH_INTERVAL = 60;
var nextRefresh = REFRESH_INTERVAL;
var dataAgeSeconds = 0;
var isConnected = true;
var isDataFresh = true;

// Ruler state
var rulerMode = false;
var rulerPoints = [null, null]; // [{lat, lon, name}, {lat, lon, name}]
var rulerLine = null;
var rulerMarkers = [];
var rulerLayer = null;

// API endpoint (to be set by the page)
var mapDataEndpoint = '';

// Initialize the map
function initMap() {
    map = L.map('map').setView(map_center, 8);

    // Base tile layers
    var baseLayers = {};
    var defaultLayer = L.tileLayer(map_options.url_tiles, {
        minZoom: map_options.min_zoom,
        maxZoom: map_options.max_zoom,
        attribution: '&copy; OpenStreetMap'
    });
    baseLayers[t('map.default_layer')] = defaultLayer;
    defaultLayer.addTo(map);

    // Alternative tile layers
    if (map_options.alternative_tiles && map_options.alternative_tiles.length > 0) {
        map_options.alternative_tiles.forEach(function(tile) {
            baseLayers[tile.name] = L.tileLayer(tile.url, {
                minZoom: map_options.min_zoom,
                maxZoom: map_options.max_zoom,
                attribution: '&copy; OpenStreetMap'
            });
        });
        layersControl = L.control.layers(baseLayers, null, { position: 'topright' }).addTo(map);
    }
    baseLayersForControl = baseLayers;

    // VEAF campaign territory: the cells under everything (below the zone circles), the front line above the zones
    map.createPane('territoryPane').style.zIndex = 350;
    map.createPane('frontPane').style.zIndex = 450;
    territoryLayer = L.layerGroup().addTo(map);
    frontLayer = L.layerGroup().addTo(map);

    // Initialize layer groups
    connectionsLayer = L.layerGroup().addTo(map);
    zonesLayer = L.layerGroup().addTo(map);
    playersLayer = L.layerGroup().addTo(map);
    labelsLayer = L.layerGroup().addTo(map);
    ejectionsLayer = L.layerGroup().addTo(map);
    markpointsLayer = L.layerGroup().addTo(map);
    missionsLayer = L.layerGroup().addTo(map);
    farpsLayer = L.layerGroup().addTo(map);
    convoysLayer = L.layerGroup().addTo(map);
    supportLayer = L.layerGroup().addTo(map);
    rulerLayer = L.layerGroup().addTo(map);

    // Load markpoints from localStorage
    loadMarkpoints();

    // Update labels, players, ejections and markpoints on zoom change
    map.on('zoomend', function() {
        updateLabels();
        updatePlayers();
        updateEjections();
        updateMarkpoints();
        updateMissions();
        updateFarps();
        updateSupport();
    });

    // Cursor position display
    var cursorCoordsEl = document.getElementById('cursor-coords');
    map.on('mousemove', function(e) {
        cursorCoordsEl.textContent = formatCursorCoords(e.latlng.lat, e.latlng.lng);
    });
    map.on('mouseout', function() {
        cursorCoordsEl.textContent = '';
    });

    // Map click for ruler mode
    map.on('click', function(e) {
        if (rulerMode) {
            setRulerPoint(e.latlng.lat, e.latlng.lng, null);
        }
    });
}

// Zone modal
function openZoneModal(zone) {
    var overlay = document.getElementById('modal-overlay');
    var body = document.getElementById('modal-body');

    var format = getCoordFormat();
    var formatLabel = format === 'dms' ? 'DMS' : (format === 'ddm' ? 'DDM' : t('coord.decimal'));
    var formattedLat = formatCoord(zone.lat, true);
    var formattedLon = formatCoord(zone.lon, false);

    var html =
        '<h3 style="margin-top: 0; color: ' + escapeHtml(zone.color) + ';">' + escapeHtml(zone.name || t('zone.unknown')) + '</h3>' +
        '<table style="width: 100%; border-collapse: collapse;">' +
            '<tr>' +
                '<td style="padding: 8px 0; color: #8892a0;">' + t('zone.coalition') + '</td>' +
                '<td style="padding: 8px 0; text-align: right; color: #e8eaed;">' + escapeHtml(sideLabel(zone.side)) + '</td>' +
            '</tr>' +
            '<tr>' +
                '<td style="padding: 8px 0; color: #8892a0;">' + t('zone.detected_units') + '</td>' +
                '<td style="padding: 8px 0; text-align: right; color: #e8eaed;">' + zone.units + '</td>' +
            '</tr>' +
            // a VEAF campaign zone has no Foothold level
            (zone.kind ? '' : modalRow(t('zone.level'), zone.level != null ? zone.level : '-')) +
            '<tr>' +
                '<td style="padding: 8px 0; color: #8892a0;">' + t('coord.latlon') + '</td>' +
                '<td style="padding: 8px 0; text-align: right; color: #e8eaed;">' + zone.lat.toFixed(6) + ', ' + zone.lon.toFixed(6) + '</td>' +
            '</tr>' +
            '<tr>' +
                '<td style="padding: 8px 0; color: #8892a0;">' + formatLabel + '</td>' +
                '<td style="padding: 8px 0; text-align: right; color: #e8eaed;">' + formattedLat + '<br>' + formattedLon + '</td>' +
            '</tr>' +
        veafZoneRows(zone) +
        '</table>';

    // Add unit groups section if available
    if (zone.unit_groups && zone.unit_groups.length > 0) {
        html += '<div style="margin-top: 16px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,0.1);">';
        html += '<h4 style="margin: 0 0 8px 0; color: #8892a0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">' + t('zone.forces') + '</h4>';

        zone.unit_groups.forEach(function(group) {
            var unitList = [];
            for (var unitType in group.units) {
                var count = group.units[unitType];
                unitList.push(escapeHtml(unitType) + (count > 1 ? ' x' + escapeHtml(count) : ''));
            }
            html += '<div style="padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.05);">';
            html += '<span style="color: #8892a0; font-size: 12px;">' + t('zone.group', { id: escapeHtml(group.group_id) }) + '</span><br>';
            html += '<span style="color: #e8eaed; font-size: 13px;">' + unitList.join(', ') + '</span>';
            html += '</div>';
        });

        html += '</div>';
    }

    body.innerHTML = html;
    overlay.classList.add('visible', 'zone-modal');
}

// VEAF dynamic campaign zones (kind is only set for them)
var VEAF_KIND_ICONS = {
    airfield: 'fa-plane-departure',
    outpost: 'fa-flag',
    factory: 'fa-industry',
    depot: 'fa-warehouse'
};
var VEAF_KIND_RADIUS = { airfield: 5000, outpost: 3000, factory: 3000, depot: 3000 };

function zoneRadius(zone) {
    if (zone.kind) {
        return VEAF_KIND_RADIUS[zone.kind] || 3000;
    }
    return Math.min(20000, Math.max(2000, 2000 * zone.level));
}

function modalRow(label, value) {
    return '<tr>' +
        '<td style="padding: 8px 0; color: #8892a0;">' + label + '</td>' +
        '<td style="padding: 8px 0; text-align: right; color: #e8eaed;">' + value + '</td>' +
    '</tr>';
}

// A side as written in the data (red, blue, neutral, disabled), in the page's language
function sideLabel(side) {
    return tOr('side.' + side, side);
}

function formatSeconds(seconds) {
    var total = Math.round(seconds || 0);
    var minutes = Math.floor(total / 60);
    var rest = total % 60;
    return minutes + ':' + (rest < 10 ? '0' : '') + rest;
}

function veafZoneRows(zone) {
    if (!zone.kind) return '';
    var rows = modalRow(t('zone.kind'), escapeHtml(tOr('kind.' + zone.kind, zone.kind)));
    if (zone.waypoint != null) {
        rows += modalRow(t('zone.waypoint'), 'WP ' + escapeHtml(zone.waypoint));
    }
    if (zone.garrison_total != null) {
        rows += modalRow(t('zone.garrison'), escapeHtml(zone.units) + ' / ' + escapeHtml(zone.garrison_total));
    }
    if (zone.structures_total != null) {
        rows += modalRow(t('zone.buildings'), escapeHtml(zone.structures_standing) + ' / ' + escapeHtml(zone.structures_total));
    }
    if (zone.capture_side) {
        rows += modalRow(t('zone.capture'), t('zone.capture_for', {
            side: escapeHtml(sideLabel(zone.capture_side)),
            time: formatSeconds(zone.capture_seconds)
        }));
    }
    rows += modalRow(t('zone.activity'), zone.awake === false ? t('zone.asleep') : t('zone.awake'));
    return rows;
}

function veafKindIcon(zone) {
    if (!zone.kind || !VEAF_KIND_ICONS[zone.kind]) return '';
    return '<i class="fa-solid ' + VEAF_KIND_ICONS[zone.kind] + '" style="color: ' + escapeHtml(zone.color) + ';"></i> ';
}

function veafCaptureIcon(zone) {
    if (!zone.capture_side) return '';
    return ' <i class="fa-solid fa-flag-checkered" style="color: ' + escapeHtml(zone.capture_side) + ';" title="' + escapeHtml(t('zone.capture_in_progress')) + '"></i>';
}

// Zone label functions
function getShortName(name) {
    if (!name || name.length <= 5) return name || '';
    return name.substring(0, 5) + '.';
}

function getFirstLine(text) {
    if (!text) return '';
    var lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (line) return line;
    }
    return '';
}

function createLabelContent(zone, zoom) {
    var content = createBaseLabelContent(zone, zoom);
    if (!zone.kind) return content;
    var suffix = veafCaptureIcon(zone);
    if (zoom > 10 && zone.waypoint != null) {
        suffix += '<br><span style="font-size: 10px; opacity: 0.8;">WP ' + escapeHtml(zone.waypoint) + '</span>';
    }
    return veafKindIcon(zone) + content + suffix;
}

function createBaseLabelContent(zone, zoom) {
    var truckIcon = zone.units > 0
        ? '<i class="fa-solid fa-truck" style="color: ' + escapeHtml(zone.color) + ';"></i>'
        : '';

    if (zoom <= 8) {
        // very low zoom: truck only
        return truckIcon;
    } else if (zoom <= 9) {
        // low zoom: flavor_text only (if available) + truck
        var label = escapeHtml(getFirstLine(zone.flavor_text));
        if (truckIcon) {
            label += label ? '<br>' + truckIcon : truckIcon;
        }
        return label;
    } else if (zoom <= 10) {
        // medium zoom: short name + flavor_text + truck
        var label = escapeHtml(getShortName(zone.name));
        var flavorLine = escapeHtml(getFirstLine(zone.flavor_text));
        if (flavorLine) {
            label += '<br><span style="font-size: 10px; opacity: 0.8;">' + flavorLine + '</span>';
        }
        if (truckIcon) {
            label += '<br>' + truckIcon;
        }
        return label;
    } else {
        // high zoom: full name + flavor_text + truck with count
        var label = escapeHtml(zone.name);
        var flavorLine = escapeHtml(getFirstLine(zone.flavor_text));
        if (flavorLine) {
            label += '<br><span style="font-size: 10px; opacity: 0.8;">' + flavorLine + '</span>';
        }
        if (zone.units > 0) {
            label += '<br>' + truckIcon + ' x' + zone.units;
        }
        return label;
    }
}

function updateLabels() {
    var zoom = map.getZoom();
    labelsLayer.clearLayers();

    zonesData.forEach(function(zone) {
        var content = createLabelContent(zone, zoom);
        if (content) {
            var marker = L.marker([zone.lat, zone.lon], {
                icon: L.divIcon({
                    className: 'zone-label',
                    html: content,
                    iconSize: [100, 40],
                    iconAnchor: [50, 20]
                })
            });
            marker.on('click', function(e) {
                if (rulerMode) {
                    setRulerPoint(zone.lat, zone.lon, zone.name);
                    L.DomEvent.stopPropagation(e);
                } else {
                    openZoneModal(zone);
                }
            });
            marker.addTo(labelsLayer);
        }
    });
}

function updateConnections() {
    connectionsLayer.clearLayers();

    connectionsData.forEach(function(conn) {
        var latlngs = [
            [conn.from_lat, conn.from_lon],
            [conn.to_lat, conn.to_lon]
        ];

        // Draw line
        var line = L.polyline(latlngs, {
            color: conn.color,
            weight: 3,
            opacity: 0.7,
            dashArray: '8, 12'
        });
        line.addTo(connectionsLayer);
    });
}

function createPlayerLabelContent(player, zoom) {
    var planeIcon = '<i class="fa-solid fa-plane" style="color: ' + escapeHtml(player.color) + ';"></i>';

    if (zoom < 10) {
        // Low zoom: plane icon only
        return planeIcon;
    } else {
        // Zoom 10+: plane icon + player name
        return planeIcon + '<br><span style="font-size: 10px;">' + escapeHtml(player.player_name) + '</span>';
    }
}

function updatePlayers() {
    var zoom = map.getZoom();
    playersLayer.clearLayers();

    playersData.forEach(function(player) {
        var content = createPlayerLabelContent(player, zoom);
        var marker = L.marker([player.lat, player.lon], {
            icon: L.divIcon({
                className: 'player-label',
                html: content,
                iconSize: [120, 40],
                iconAnchor: [60, 20]
            })
        });
        marker.bindTooltip(escapeHtml(player.player_name) + '<br>' + escapeHtml(player.unit_type), {
            direction: 'top',
            offset: [0, -10]
        });
        marker.on('click', function(e) {
            if (rulerMode) {
                setRulerPoint(player.lat, player.lon, player.player_name);
                L.DomEvent.stopPropagation(e);
            }
        });
        marker.addTo(playersLayer);
    });
}

// Ejected pilots
function updateEjections() {
    var zoom = map.getZoom();
    ejectionsLayer.clearLayers();

    ejectionsData.forEach(function(pilot) {
        var icon = '<i class="fa-solid fa-parachute-box"></i>';
        var content = zoom >= 10
            ? icon + '<br><span style="font-size: 9px;">' + escapeHtml(pilot.player_name) + '</span>'
            : icon;

        var marker = L.marker([pilot.lat, pilot.lon], {
            icon: L.divIcon({
                className: pilot.lost_credits > 0 ? 'ejection-label green' : 'ejection-label',
                html: content,
                iconSize: [100, 40],
                iconAnchor: [50, 20]
            })
        });

        marker.bindTooltip(escapeHtml(pilot.player_name) + '<br>' + t('ejected.altitude', { altitude: Math.round(pilot.altitude) }), {
            direction: 'top',
            offset: [0, -10]
        });

        marker.on('click', function(e) {
            if (rulerMode) {
                setRulerPoint(pilot.lat, pilot.lon, pilot.player_name);
                L.DomEvent.stopPropagation(e);
            } else {
                openPilotModal(pilot);
            }
        });

        marker.addTo(ejectionsLayer);
    });
}

// Mission markers
function updateMissions() {
    missionsLayer.clearLayers();
    var zoom = map.getZoom();

    missionsData.forEach(function(mission) {
        var icon = '<i class="fa-solid fa-crosshairs"></i>';
        var content = zoom >= 10
            ? icon + '<br><span style="font-size: 9px;">' + escapeHtml(mission.title) + '</span>'
            : icon;

        var marker = L.marker([mission.lat, mission.lon], {
            icon: L.divIcon({
                className: 'mission-label',
                html: content,
                iconSize: [100, 40],
                iconAnchor: [50, 20]
            })
        });

        marker.bindTooltip(escapeHtml(mission.title), {
            direction: 'top',
            offset: [0, -10]
        });

        marker.on('click', function(e) {
            if (rulerMode) {
                setRulerPoint(mission.lat, mission.lon, mission.title);
                L.DomEvent.stopPropagation(e);
            }
        });

        marker.addTo(missionsLayer);
    });
}

// FARP modal
function openFarpModal(farp) {
    var overlay = document.getElementById('modal-overlay');
    var body = document.getElementById('modal-body');

    var format = getCoordFormat();
    var formatLabel = format === 'dms' ? 'DMS' : (format === 'ddm' ? 'DDM' : t('coord.decimal'));
    var formattedLat = formatCoord(farp.lat, true);
    var formattedLon = formatCoord(farp.lon, false);

    var html =
        '<h3 style="margin-top: 0; color: #60a5fa;"><i class="fa-solid fa-helicopter"></i> ' + escapeHtml(farp.name) + '</h3>' +
        '<table style="width: 100%; border-collapse: collapse;">' +
            '<tr>' +
                '<td style="padding: 8px 0; color: #8892a0;">' + t('coord.latlon') + '</td>' +
                '<td style="padding: 8px 0; text-align: right; color: #e8eaed;">' + farp.lat.toFixed(6) + ', ' + farp.lon.toFixed(6) + '</td>' +
            '</tr>' +
            '<tr>' +
                '<td style="padding: 8px 0; color: #8892a0;">' + formatLabel + '</td>' +
                '<td style="padding: 8px 0; text-align: right; color: #e8eaed;">' + formattedLat + '<br>' + formattedLon + '</td>' +
            '</tr>' +
        '</table>';

    body.innerHTML = html;
    overlay.classList.add('visible', 'zone-modal');
}

// FARP markers
function updateFarps() {
    farpsLayer.clearLayers();
    var zoom = map.getZoom();

    farpsData.forEach(function(farp) {
        var icon = '<i class="fa-solid fa-helicopter"></i>';
        var content = zoom >= 10
            ? icon + '<br><span style="font-size: 9px;">' + escapeHtml(farp.name) + '</span>'
            : icon;

        var marker = L.marker([farp.lat, farp.lon], {
            icon: L.divIcon({
                className: 'farp-label',
                html: content,
                iconSize: [100, 40],
                iconAnchor: [50, 20]
            })
        });

        marker.bindTooltip(escapeHtml(farp.name), {
            direction: 'top',
            offset: [0, -10]
        });

        marker.on('click', function(e) {
            if (rulerMode) {
                setRulerPoint(farp.lat, farp.lon, farp.name);
                L.DomEvent.stopPropagation(e);
            } else {
                openFarpModal(farp);
            }
        });

        marker.addTo(farpsLayer);
    });
}

function updateNavbar(progress, missionsCount, ejectedPilotsCount, blueCredits, redCredits) {
    // Update progress percentage
    var progressElement = document.getElementById('progress-value');
    if (progressElement) {
        progressElement.textContent = Math.round(progress);
    }

    // Update missions count and link state
    var missionsLink = document.getElementById('missions-link');
    var missionsBadge = document.getElementById('missions-badge');
    if (missionsBadge) {
        missionsBadge.textContent = missionsCount;
    }
    if (missionsLink) {
        if (missionsCount === 0) {
            missionsLink.classList.add('disabled');
        } else {
            missionsLink.classList.remove('disabled');
        }
    }

    // Update ejected pilots count and badge style
    var ejectedCount = document.getElementById('ejected-pilots-count');
    if (ejectedCount) {
        ejectedCount.textContent = ejectedPilotsCount;
        if (ejectedPilotsCount > 0) {
            ejectedCount.classList.add('navbar-badge-orange');
            ejectedCount.classList.remove('navbar-badge-gray');
        } else {
            ejectedCount.classList.remove('navbar-badge-orange');
            ejectedCount.classList.add('navbar-badge-gray');
        }
    }

    // Update coalition credits
    var creditsBlue = document.getElementById('credits-blue');
    var creditsRed = document.getElementById('credits-red');
    if (creditsBlue) {
        creditsBlue.textContent = Math.round(blueCredits || 0);
    }
    if (creditsRed) {
        creditsRed.textContent = Math.round(redCredits || 0);
    }
}

// VEAF campaign: resource stock of each side (the badges exist only when the campaign counts it)
function updateResources(blueResources, redResources) {
    var resourcesBlue = document.getElementById('resources-blue');
    var resourcesRed = document.getElementById('resources-red');
    if (resourcesBlue && blueResources != null) {
        resourcesBlue.textContent = Math.round(blueResources);
    }
    if (resourcesRed && redResources != null) {
        resourcesRed.textContent = Math.round(redResources);
    }
}

// VEAF campaign: the territory borders, as the F10 map draws them. The layers are listed in the layer
// control only for a campaign that carries them, so that the Foothold maps keep their map as it was.
function ensureBordersInLayerControl() {
    if (!layersControl) {
        layersControl = L.control.layers(baseLayersForControl, null, { position: 'topright' }).addTo(map);
    }
    if (!layersControl.bordersAdded) {
        layersControl.addOverlay(territoryLayer, t('layers.territory'));
        layersControl.addOverlay(frontLayer, t('layers.front'));
        layersControl.bordersAdded = true;
    }
}

function updateTerritory() {
    territoryLayer.clearLayers();
    frontLayer.clearLayers();
    if (territoryData.length === 0 && frontData.length === 0) {
        return;
    }
    ensureBordersInLayerControl();

    territoryData.forEach(function(cell) {
        L.polygon(cell.polygon, {
            pane: 'territoryPane',
            interactive: false,
            stroke: false,
            fillColor: cell.color,
            fillOpacity: 0.12
        }).addTo(territoryLayer);
    });

    frontData.forEach(function(segment) {
        L.polyline(segment, {
            pane: 'frontPane',
            interactive: false,
            color: '#222',
            weight: 3,
            opacity: 0.85
        }).addTo(frontLayer);
    });
}

// VEAF campaign: assault convoys on the road, a line from their zone to their target
function updateConvoys() {
    convoysLayer.clearLayers();

    convoysData.forEach(function(convoy) {
        L.polyline([[convoy.from_lat, convoy.from_lon], [convoy.to_lat, convoy.to_lon]], {
            color: convoy.color,
            weight: 4,
            opacity: 0.9
        }).addTo(convoysLayer);

        // the truck drawn two thirds of the way: the convoy's true position is not saved
        var lat = convoy.from_lat + (convoy.to_lat - convoy.from_lat) * 2 / 3;
        var lon = convoy.from_lon + (convoy.to_lon - convoy.from_lon) * 2 / 3;
        var marker = L.marker([lat, lon], {
            icon: L.divIcon({
                className: 'convoy-label',
                html: '<i class="fa-solid fa-truck-moving" style="color: ' + escapeHtml(convoy.color) + ';"></i>',
                iconSize: [30, 30],
                iconAnchor: [15, 15]
            })
        });
        marker.bindTooltip(
            t('convoy.tooltip', { side: escapeHtml(sideLabel(convoy.side)) }) + '<br>' +
            escapeHtml(convoy.from_zone) + ' &rarr; ' + escapeHtml(convoy.to_zone) + '<br>' +
            t('convoy.vehicles', { n: escapeHtml(convoy.units) }),
            { direction: 'top', offset: [0, -10] }
        );
        marker.addTo(convoysLayer);
    });
}

// VEAF campaign: the AWACS and tankers where they fly now, with their frequency and TACAN
// kinds: awacs, tanker_boom, tanker_basket, tanker_both, tanker
function supportKindLabel(kind) {
    return tOr('support.' + kind, t('support.other'));
}

function supportRadio(aircraft) {
    var parts = [];
    if (aircraft.frequency != null) {
        parts.push(Number(aircraft.frequency).toFixed(2) + ' MHz');
    }
    if (aircraft.tacan) {
        parts.push('TACAN ' + aircraft.tacan);
    }
    return parts.join(' · ');
}

function updateSupport() {
    supportLayer.clearLayers();
    var zoom = map.getZoom();

    supportData.forEach(function(aircraft) {
        var icon = aircraft.kind === 'awacs' ? 'fa-satellite-dish' : 'fa-gas-pump';
        var radio = supportRadio(aircraft);
        var html = '<i class="fa-solid ' + icon + '" style="color: ' + escapeHtml(aircraft.color) + ';"></i>';
        if (zoom >= 8) {
            html += '<br><span>' + escapeHtml(aircraft.name) + (radio ? '<br>' + escapeHtml(radio) : '') + '</span>';
        }
        var marker = L.marker([aircraft.lat, aircraft.lon], {
            icon: L.divIcon({
                className: 'support-label',
                html: html,
                iconSize: [120, 50],
                iconAnchor: [60, 12]
            })
        });
        var altitude = aircraft.altitude != null ? Math.round(aircraft.altitude * 3.28084 / 100) * 100 + ' ft' : '';
        marker.bindTooltip(
            escapeHtml(aircraft.name) + ' — ' + escapeHtml(supportKindLabel(aircraft.kind)) +
            (radio ? '<br>' + escapeHtml(radio) : '') +
            (altitude ? '<br>' + escapeHtml(altitude) : ''),
            { direction: 'top', offset: [0, -10] }
        );
        marker.on('click', function(e) {
            if (rulerMode) {
                setRulerPoint(aircraft.lat, aircraft.lon, aircraft.name);
                L.DomEvent.stopPropagation(e);
            }
        });
        marker.addTo(supportLayer);
    });
}

function updateFreshnessWidget() {
    var widget = document.getElementById('freshness-widget');
    var countdown = document.getElementById('countdown');
    var tooltip = document.getElementById('freshness-tooltip');
    var progressRing = document.querySelector('.progress-ring-fill');

    widget.classList.remove('fresh', 'stale', 'disconnected');

    // Update progress ring
    if (progressRing) {
        var circumference = 2 * Math.PI * 10; // r=10
        var progressPercent = nextRefresh / REFRESH_INTERVAL;
        var offset = circumference * (1 - progressPercent);
        progressRing.style.strokeDashoffset = offset;
    }

    if (!isConnected) {
        widget.classList.add('disconnected');
        countdown.textContent = t('freshness.offline');
        tooltip.textContent = t('freshness.connection_lost');
    } else if (isDataFresh) {
        widget.classList.add('fresh');
        countdown.textContent = nextRefresh + 's';
        tooltip.textContent = t('freshness.fresh', { age: Math.round(dataAgeSeconds), n: nextRefresh });
    } else {
        widget.classList.add('stale');
        countdown.textContent = nextRefresh + 's';
        var minutes = Math.floor(dataAgeSeconds / 60);
        tooltip.textContent = t('freshness.stale', { minutes: minutes, n: nextRefresh });
    }
}

function loadData() {
    fetch(mapDataEndpoint)
        .then(function(r) {
            if (!r.ok) throw new Error('API error');
            return r.json();
        })
        .then(function(data) {
            isConnected = true;
            dataAgeSeconds = data.age_seconds;
            isDataFresh = data.is_fresh;
            nextRefresh = REFRESH_INTERVAL;
            updateFreshnessWidget();
            updateNavbar(data.progress, data.missions_count, data.ejected_pilots_count, data.blue_credits, data.red_credits);
            updateResources(data.blue_resources, data.red_resources);

            zonesLayer.clearLayers();
            data.zones.forEach(function(p) {
                var circle = L.circle([p.lat, p.lon], {
                    color: p.color,
                    fillColor: p.color,
                    fillOpacity: p.awake === false ? 0.15 : 0.3,
                    radius: zoneRadius(p),
                }).addTo(zonesLayer);

                if (p.capture_side) {
                    // a capture in progress: a dashed ring in the capturing side's colour
                    L.circle([p.lat, p.lon], {
                        color: p.capture_side,
                        fill: false,
                        weight: 3,
                        dashArray: '6, 6',
                        radius: zoneRadius(p) * 1.4,
                        interactive: false
                    }).addTo(zonesLayer);
                }

                circle.on('click', function(e) {
                    if (rulerMode) {
                        setRulerPoint(p.lat, p.lon, p.name);
                        L.DomEvent.stopPropagation(e);
                    } else {
                        openZoneModal(p);
                    }
                });
            });

            zonesData = data.zones;
            connectionsData = data.connections || [];
            playersData = data.players || [];
            ejectionsData = data.ejected_pilots || [];
            missionsData = data.missions || [];
            farpsData = data.farps || [];
            convoysData = data.convoys || [];
            supportData = data.support || [];
            territoryData = data.territory || [];
            frontData = data.front || [];
            updateTerritory();
            updateConnections();
            updateConvoys();
            updateSupport();
            updatePlayers();
            updateEjections();
            updateMissions();
            updateFarps();
            updateLabels();
        })
        .catch(function(error) {
            console.error(error);
            isConnected = false;
            updateFreshnessWidget();
        });
}

// Force immediate data refresh (called on freshness widget click)
function forceRefresh() {
    loadData();
}

// Start countdown timer and data refresh
function startRefreshTimer() {
    // Countdown timer - updates every second
    setInterval(function() {
        if (nextRefresh > 0) {
            nextRefresh--;
            dataAgeSeconds++;
        }
        if (nextRefresh <= 0) {
            nextRefresh = REFRESH_INTERVAL;
        }
        updateFreshnessWidget();
    }, 1000);

    // Initial load
    loadData();

    // Refresh every REFRESH_INTERVAL seconds
    setInterval(loadData, REFRESH_INTERVAL * 1000);
}

// Toggle ruler measurement mode
function toggleRulerMode() {
    rulerMode = !rulerMode;
    var toggle = document.getElementById('ruler-toggle');
    var widget = document.getElementById('ruler-widget');

    if (rulerMode) {
        toggle.classList.add('active');
        widget.classList.remove('hidden');
        document.getElementById('map').style.cursor = 'crosshair';
    } else {
        toggle.classList.remove('active');
        widget.classList.add('hidden');
        document.getElementById('map').style.cursor = '';
        clearRuler();
    }
}

// Clear ruler measurement
function clearRuler() {
    rulerPoints = [null, null];
    rulerLayer.clearLayers();
    rulerLine = null;
    rulerMarkers = [];
    updateRulerWidget();
}

// Set a ruler measurement point
function setRulerPoint(lat, lon, name) {
    if (!rulerMode) return;

    // If both points are set, start fresh
    if (rulerPoints[0] && rulerPoints[1]) {
        clearRuler();
    }

    // Determine which point to set
    var pointIndex = rulerPoints[0] ? 1 : 0;
    rulerPoints[pointIndex] = { lat: lat, lon: lon, name: name || null };

    // Create marker for this point
    var markerLabel = pointIndex === 0 ? 'A' : 'B';
    var marker = L.marker([lat, lon], {
        icon: L.divIcon({
            className: 'ruler-marker',
            html: '<div class="ruler-marker-label">' + markerLabel + '</div>',
            iconSize: [24, 24],
            iconAnchor: [12, 12]
        })
    }).addTo(rulerLayer);
    rulerMarkers.push(marker);

    // If both points set, draw line
    if (rulerPoints[0] && rulerPoints[1]) {
        drawRulerLine();
    }

    updateRulerWidget();
}

// Draw the ruler line between two points
function drawRulerLine() {
    if (!rulerPoints[0] || !rulerPoints[1]) return;

    if (rulerLine) {
        rulerLayer.removeLayer(rulerLine);
    }

    rulerLine = L.polyline([
        [rulerPoints[0].lat, rulerPoints[0].lon],
        [rulerPoints[1].lat, rulerPoints[1].lon]
    ], {
        color: '#fbbf24',
        weight: 3,
        opacity: 0.9,
        dashArray: '10, 10'
    }).addTo(rulerLayer);
}

// Update the ruler widget display
function updateRulerWidget() {
    var point1Coords = document.getElementById('ruler-point-1');
    var point2Coords = document.getElementById('ruler-point-2');
    var distanceEl = document.getElementById('ruler-distance');
    var bearingEl = document.getElementById('ruler-bearing');
    var timeEl = document.getElementById('ruler-time');

    // Update point displays
    if (rulerPoints[0]) {
        var label1 = rulerPoints[0].name ? rulerPoints[0].name : t('ruler.point_a');
        point1Coords.textContent = label1;
    } else {
        point1Coords.textContent = t('ruler.click_to_set');
    }

    if (rulerPoints[1]) {
        var label2 = rulerPoints[1].name ? rulerPoints[1].name : t('ruler.point_b');
        point2Coords.textContent = label2;
    } else {
        point2Coords.textContent = t('ruler.click_to_set');
    }

    // Calculate and display measurements
    if (rulerPoints[0] && rulerPoints[1]) {
        var distance = calculateDistance(
            rulerPoints[0].lat, rulerPoints[0].lon,
            rulerPoints[1].lat, rulerPoints[1].lon
        );
        var bearing = calculateBearing(
            rulerPoints[0].lat, rulerPoints[0].lon,
            rulerPoints[1].lat, rulerPoints[1].lon
        );
        var speed = getRulerSpeed();

        distanceEl.textContent = formatDistance(distance);
        bearingEl.textContent = formatBearing(bearing);
        timeEl.textContent = calculateFlightTime(distance, speed) + ' @ ' + speed + ' kt';
    } else {
        distanceEl.textContent = '--';
        bearingEl.textContent = '--';
        timeEl.textContent = '--';
    }
}

// ============================================
// Markpoint management functions
// ============================================

// Save markpoints to localStorage
function saveMarkpoints() {
    localStorage.setItem('foothold-markpoints', JSON.stringify(markpointsData));
}

// Load markpoints from localStorage
function loadMarkpoints() {
    var saved = localStorage.getItem('foothold-markpoints');
    if (saved) {
        try {
            markpointsData = JSON.parse(saved);
            updateMarkpoints();
        } catch (e) {
            console.error('Failed to load markpoints:', e);
            markpointsData = [];
        }
    }
}

// Add a new markpoint
function addMarkpoint(lat, lon, label) {
    var markpoint = { lat: lat, lon: lon, label: label || t('markpoint.default') };
    markpointsData.push(markpoint);
    saveMarkpoints();
    updateMarkpoints();
}

// Remove a markpoint by index
function removeMarkpoint(index) {
    markpointsData.splice(index, 1);
    saveMarkpoints();
    updateMarkpoints();
}

// Clear all markpoints
function clearAllMarkpoints() {
    markpointsData = [];
    saveMarkpoints();
    updateMarkpoints();
}

// Update markpoints display on map
function updateMarkpoints() {
    markpointsLayer.clearLayers();

    markpointsData.forEach(function(mp, index) {
        var zoom = map.getZoom();
        var content = '<i class="fa-solid fa-location-dot"></i>';
        if (zoom >= 10) {
            content += '<br><span style="font-size: 10px;">' + escapeHtml(mp.label) + '</span>';
        }

        var marker = L.marker([mp.lat, mp.lon], {
            icon: L.divIcon({
                className: 'markpoint-label',
                html: content,
                iconSize: [100, 40],
                iconAnchor: [50, 20]
            })
        });

        marker.bindTooltip(escapeHtml(mp.label) + '<br>' + formatCoord(mp.lat, true) + '<br>' + formatCoord(mp.lon, false), {
            direction: 'top',
            offset: [0, -10]
        });

        marker.on('click', function(e) {
            if (rulerMode) {
                setRulerPoint(mp.lat, mp.lon, mp.label);
                L.DomEvent.stopPropagation(e);
            } else {
                openMarkpointDetailModal(mp, index);
            }
        });

        marker.addTo(markpointsLayer);
    });
}
