#!/bin/sh
# Run ON the UGREEN NAS, with an authorized Docker user (sudo if required).
# Reuses the existing Tailscale host-network container. Does not touch Caddy or port 443.
set -eu
umask 077
cd "$(dirname "$0")"
die() { printf '%s\n' "$*" >&2; exit 1; }
command -v docker >/dev/null || die 'Docker is unavailable.'
command -v openssl >/dev/null || die 'OpenSSL is unavailable.'
command -v curl >/dev/null || die 'curl is unavailable.'
docker compose version >/dev/null
[ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' tailscale)" = host ] || die 'Tailscale must use host networking.'
[ "$(docker inspect -f '{{.State.Running}}' tailscale)" = true ] || die 'Tailscale is not running.'
docker exec tailscale tailscale status >/dev/null
status=$(docker exec tailscale tailscale funnel status)
if printf '%s\n' "$status" | grep -q ':8443'; then
  die 'Port 8443 is already configured. Inspect Tailscale before making changes; no existing route was replaced.'
fi
# Infer only the exact previously configured Wrestling Videos/Test bind.
if [ "$#" -gt 0 ]; then
  folder=$1
else
  test_folder=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/srv"}}{{.Source}}{{end}}{{end}}' video-server)
  [ "$(basename "$test_folder")" = Test ] || die 'Cannot identify the approved video folder; supply its absolute NAS path.'
  folder=$(dirname "$test_folder")
fi
folder=$(cd "$folder" && pwd -P) || die 'Video directory not found.'
[ "$(basename "$folder")" = 'Wrestling Videos' ] || die 'For safety, only mount the dedicated Wrestling Videos folder.'
case "$folder" in *"'"*|*'
'*) die 'Unsupported path characters.';; esac
printf 'Approved video folder: %s\n' "$folder"
# Do not overwrite existing credentials.
envfile=.env.wrestflix
if [ ! -f "$envfile" ]; then
  uid=$(stat -c %u "$folder")
  gid=$(stat -c %g "$folder")
  [ "$uid" != 0 ] || uid=${SUDO_UID:-1000}
  [ "$gid" != 0 ] || gid=${SUDO_GID:-1000}
  {
    printf "VIDEO_FOLDER='%s'\n" "$folder"
    printf 'NAS_UID=%s\nNAS_GID=%s\nWRESTFLIX_LOCAL_PORT=8096\n' "$uid" "$gid"
    printf 'ACCESS_CODE=%s\n' "$(openssl rand -hex 24)"
    printf 'SIGNING_SECRET=%s\n' "$(openssl rand -hex 32)"
  } > "$envfile"
fi
chmod 600 "$envfile"
docker compose --env-file "$envfile" -p wrestflix -f compose.funnel.yaml up -d --build
i=0
until curl -fsS http://127.0.0.1:8096/health >/dev/null; do
  i=$((i+1)); [ "$i" -lt 20 ] || die 'Local API did not start; inspect container logs locally.'
  sleep 2
done
[ "$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:8096/api/videos)" = 401 ] || die 'Unauthenticated request did not return 401.'
# Validate actual catalog and range streaming without printing credentials or media URLs.
docker compose --env-file "$envfile" -p wrestflix -f compose.funnel.yaml exec -T api node --input-type=module -e '
const base="http://127.0.0.1:8080";
const login=await fetch(base+"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:process.env.ACCESS_CODE})});
if(!login.ok)throw Error("Login failed");
const {token}=await login.json();
const headers={Authorization:"Bearer "+token};
const cat=await fetch(base+"/api/videos",{headers});
if(!cat.ok)throw Error("Catalog failed");
const {videos}=await cat.json(); console.log("Videos detected: "+videos.length);
if(!videos.length)throw Error("No videos found; check path and permissions");
const r=await fetch(base+"/api/play/"+videos[0].id,{method:"POST",headers});
if(!r.ok)throw Error("Playback link failed");
const {url}=await r.json();
const media=await fetch(new URL(url,base),{headers:{Range:"bytes=0-0"}});
if(media.status!==206)throw Error("Range check failed");
await media.arrayBuffer(); console.log("Protected catalog and HTTP Range verified locally");
'
# Confirm the configured hostname before publishing. No public SSH or admin ports.
docker exec tailscale tailscale status --json | grep -Fq 'ugreen-videos.tailc493dc.ts.net' || die 'Tailscale hostname differs; inspect before publishing.'
docker exec tailscale tailscale funnel --bg --https=8443 http://127.0.0.1:8096
printf '\nExpected API: https://ugreen-videos.tailc493dc.ts.net:8443\n'
curl --max-time 20 -fsS https://ugreen-videos.tailc493dc.ts.net:8443/health || die 'Public health check failed; inspect Funnel status.'
printf '\nAccess code saved locally in %s/%s (ACCESS_CODE). Do not disclose SIGNING_SECRET.\n' "$(pwd)" "$envfile"
printf 'Old Caddy public test route remains unchanged; restrict it separately if it contains private content.\n'
