# Prepares the OSRM road network for Nepal (run once, and again to refresh the map).
# Run from backend/:  powershell -ExecutionPolicy Bypass -File scripts\osrm-prepare.ps1
# Then start it:      docker compose --profile routing up -d osrm
# and set OSRM_URL=http://127.0.0.1:5000 in backend/.env.
#
# Steps (OSRM Multi-Level Dijkstra pipeline): extract the road graph with the car profile,
# partition it into cells, customize the cell weights. MLD is used instead of Contraction
# Hierarchies because its weights can be updated later (osrm-customize --segment-speed-file),
# which is how measured traffic speeds would be fed back in.

param([switch]$Refresh)

$ErrorActionPreference = 'Stop'
$image = 'ghcr.io/project-osrm/osrm-backend:latest'
$data = Join-Path $PSScriptRoot '..\osrm-data' | Resolve-Path -ErrorAction SilentlyContinue
if (-not $data) { $data = New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot '..\osrm-data') }
$data = "$data"
$pbf = Join-Path $data 'nepal-latest.osm.pbf'

if ($Refresh -or -not (Test-Path $pbf)) {
    Write-Host 'Downloading the Nepal extract from Geofabrik (about 415 MB)...'
    curl.exe -L --fail -o $pbf https://download.geofabrik.de/asia/nepal-latest.osm.pbf
}

docker pull $image
docker run --rm -v "${data}:/data" $image osrm-extract -p /opt/car.lua /data/nepal-latest.osm.pbf
docker run --rm -v "${data}:/data" $image osrm-partition /data/nepal-latest.osrm
docker run --rm -v "${data}:/data" $image osrm-customize /data/nepal-latest.osrm
Write-Host 'Done. Start it with: docker compose --profile routing up -d osrm'
