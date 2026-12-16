#!/bin/bash
# localSim bootstrap: run once AT EACH MAC, before anything can reach the rig over SSH.
# Everything after this runs from the primary with `lsim rig setup`.
#
#   On the rig:      bash rig-bootstrap.sh rig "<the primary's public key line>"
#   On the primary:  bash rig-bootstrap.sh primary
#
# Get the primary's key line with:  cat ~/.ssh/id_ed25519.pub
# Safe to run again: it only changes what is not already set.
set -euo pipefail

RIG_IP="${LSIM_RIG_IP:-10.0.0.1}"
PRIMARY_IP="${LSIM_PRIMARY_IP:-10.0.0.2}"
MASK="255.255.255.0"

usage() {
  sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}

ROLE="${1:-}"
case "$ROLE" in
  rig) SELF_IP="$RIG_IP"; PEER_IP="$PRIMARY_IP" ;;
  primary) SELF_IP="$PRIMARY_IP"; PEER_IP="$RIG_IP" ;;
  *) usage ;;
esac

step() { printf '\n== %s\n' "$1"; }
# No pipe into grep -q: with pipefail an early grep exit can read as a failure.
has_ip() { [[ "$(ifconfig bridge0 2>/dev/null)" == *"inet $SELF_IP "* ]]; }

step "User"
echo "   $(whoami)"

step "Thunderbolt Bridge: $SELF_IP/24, no router"
SERVICE=$(networksetup -listallnetworkservices | sed 's/^\*//' | grep -i "thunderbolt bridge" | head -1 || true)
if [ -z "$SERVICE" ]; then
  echo "   No 'Thunderbolt Bridge' network service. Services here:"
  networksetup -listallnetworkservices
  exit 1
fi
if has_ip; then
  echo "   already set"
else
  echo "   setting it (macOS asks for your password)"
  sudo networksetup -setnetworkserviceenabled "$SERVICE" on
  sudo networksetup -setmanual "$SERVICE" "$SELF_IP" "$MASK"
  for _ in $(seq 10); do
    has_ip && break
    sleep 1
  done
  if ! has_ip; then
    # macOS sometimes keeps the link-local address until the service restarts.
    sudo networksetup -setnetworkserviceenabled "$SERVICE" off
    sleep 2
    sudo networksetup -setnetworkserviceenabled "$SERVICE" on
    sleep 4
  fi
fi
ifconfig bridge0 | grep "inet " || echo "   bridge0 has no IPv4 address: is the cable in?"

if [ "$ROLE" = "rig" ]; then
  KEY="${2:-}"
  step "Primary's SSH key"
  if [ -z "$KEY" ]; then
    echo "   Missing: pass the primary's public key line as the second argument."
    exit 1
  fi
  # Keep only "type base64" so no email or hostname from the key's comment is stored.
  KEY_TYPE=$(echo "$KEY" | awk '{print $1}')
  KEY_BODY=$(echo "$KEY" | awk '{print $2}')
  case "$KEY_TYPE" in
    ssh-ed25519 | ecdsa-sha2-nistp256 | ssh-rsa) ;;
    *) echo "   That does not look like a public key line (got '$KEY_TYPE')."; exit 1 ;;
  esac
  mkdir -p ~/.ssh && chmod 700 ~/.ssh
  touch ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys
  if grep -qF "$KEY_BODY" ~/.ssh/authorized_keys; then
    echo "   already present"
  else
    echo "$KEY_TYPE $KEY_BODY lsim-primary" >>~/.ssh/authorized_keys
    echo "   added"
  fi

  step "Remote Login (SSH)"
  if nc -z -G 2 127.0.0.1 22 2>/dev/null; then
    echo "   on"
  else
    echo "   OFF. Turn it on: System Settings > General > Sharing > Remote Login."
  fi
fi

step "Can this Mac see the other one ($PEER_IP)?"
if ping -c 2 -t 3 "$PEER_IP" >/dev/null 2>&1; then
  echo "   yes"
else
  echo "   no answer yet (fine if the other Mac is not bootstrapped)"
fi

echo
if [ "$ROLE" = "rig" ]; then
  echo "Rig done. On the primary, add to ~/.ssh/config:"
  echo "  Host rig-alpha"
  echo "    HostName $RIG_IP"
  echo "    User $(whoami)"
else
  echo "Primary done. Next: bootstrap the rig, then run 'lsim rig setup'."
fi
