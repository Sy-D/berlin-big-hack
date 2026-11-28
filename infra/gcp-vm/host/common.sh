#!/bin/bash
set -Eeuo pipefail
export DEBIAN_FRONTEND=noninteractive
download() {
  curl --fail --silent --show-error --location --retry 5 "$1" -o "$2"
  echo "$3  $2" | sha256sum -c -
}
apt-get -o DPkg::Lock::Timeout=600 -o Acquire::Retries=4 update
apt-get -o DPkg::Lock::Timeout=600 -o Acquire::Retries=4 install -y auditd rsyslog ufw unattended-upgrades curl gnupg jq
systemctl enable --now rsyslog auditd
touch /var/log/auth.log
kex=curve25519-sha256
if ssh -Q kex | grep -Fx mlkem768x25519-sha256 >/dev/null; then
  kex="mlkem768x25519-sha256,$kex"
elif ssh -Q kex | grep -Fx sntrup761x25519-sha512@openssh.com >/dev/null; then
  kex="sntrup761x25519-sha512@openssh.com,$kex"
fi
cat >/etc/ssh/sshd_config.d/00-hardening.conf <<EOF
KexAlgorithms $kex
Ciphers chacha20-poly1305@openssh.com,aes256-gcm@openssh.com,aes128-gcm@openssh.com
MACs hmac-sha2-512-etm@openssh.com,hmac-sha2-256-etm@openssh.com
PasswordAuthentication no
PermitRootLogin no
DisableForwarding yes
X11Forwarding no
PermitTunnel no
EOF
awk '/^#/ || $5 >= 3071' /etc/ssh/moduli >/etc/ssh/moduli.filtered
mv /etc/ssh/moduli.filtered /etc/ssh/moduli
install -d -m 0755 /run/sshd
sshd -t
systemctl reload-or-restart ssh
cat >/etc/audit/rules.d/50-host.rules <<'EOF'
-a always,exit -F arch=b64 -S execve,execveat -F euid>=1 -F euid<1000 -F exe=/usr/bin/bash -k service_shell
-a always,exit -F arch=b64 -S execve,execveat -F euid>=1 -F euid<1000 -F exe=/usr/bin/dash -k service_shell
-a always,exit -F arch=b64 -S execve,execveat -F auid>=1000 -F auid!=unset -k execution
-a always,exit -F arch=b32 -S execve,execveat -F auid>=1000 -F auid!=unset -k execution
-a always,exit -F arch=b64 -S execve,execveat -F uid>=100000 -k container_exec
-w /etc/passwd -p wa -k identity
-w /etc/shadow -p wa -k identity
-w /etc/group -p wa -k identity
-w /etc/sudoers -p wa -k sudoers
-w /etc/sudoers.d -p wa -k sudoers
-w /etc/ssh/sshd_config -p wa -k sshd
-w /etc/ssh/sshd_config.d -p wa -k sshd
-w /var/log/auth.log -p wa -k auth_log
EOF
augenrules --load
cat >/etc/default/grub.d/99-audit.cfg <<'EOF'
GRUB_CMDLINE_LINUX="$GRUB_CMDLINE_LINUX audit=1"
EOF
update-grub
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nStorage=persistent\nMaxRetentionSec=30day\nSystemMaxUse=1G\n' >/etc/systemd/journald.conf.d/retention.conf
systemctl restart systemd-journald
ufw default deny incoming
ufw allow from 35.235.240.0/20 to any port 22 proto tcp
ufw --force enable

# Run in a separate shell so errexit stays active inside each install.
run_telemetry() {
  "$@" &
  wait "$!" || logger -p auth.err -t gce-boot "$1 failed"
}
install_ops_agent() {
if ! dpkg-query -W google-cloud-ops-agent >/dev/null 2>&1; then
  download https://dl.google.com/cloudagents/add-google-cloud-ops-agent-repo.sh /run/ops-repo.sh d8c492ff1a37036694ae3cd57ac31d241209a0b31c42ec6c6c713b4a97bcfd35
  bash /run/ops-repo.sh --also-install
fi
# /var/log/gce-remote holds lines a lab app VM forwards to the manager (manager.sh.tftpl).
cat >/etc/google-cloud-ops-agent/config.yaml <<'EOF'
logging:
  receivers:
    auth:
      type: files
      include_paths: [/var/log/auth.log, /var/log/gce-remote/auth.log]
    audit:
      type: files
      include_paths: [/var/log/audit/audit.log, /var/log/gce-remote/audit.log]
    journal:
      type: systemd_journald
    application:
      type: files
      include_paths: [/var/log/gce-app/events.log, /var/log/gce-remote/app-events.log]
  processors:
    parse_event:
      type: parse_json
  service:
    pipelines:
      host:
        receivers: [auth, audit, journal]
      events:
        receivers: [application]
        processors: [parse_event]
EOF
systemctl restart google-cloud-ops-agent
}
