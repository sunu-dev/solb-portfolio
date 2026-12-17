#!/usr/bin/env bash
# 주비 DB 서버 기본 보안 설정 (Ubuntu 24.04, Lightsail). 여러 번 실행해도 같은 결과가 되게 작성.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
hostnamectl set-hostname joobi-db
apt-get update -q
apt-get -yq -o Dpkg::Options::=--force-confold upgrade
apt-get -yq install unattended-upgrades fail2ban ufw ca-certificates curl gnupg jq

# 자동 보안 업데이트(재부팅은 하지 않음 — DB가 갑자기 내려가지 않게)
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'X'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
X

# SSH: 열쇠로만, root 접속 금지
cat > /etc/ssh/sshd_config.d/60-joobi.conf <<'X'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
X
sshd -t && systemctl reload ssh

# 무작위 접속 차단
cat > /etc/fail2ban/jail.d/sshd.local <<'X'
[sshd]
enabled = true
maxretry = 5
bantime = 1h
X
systemctl enable --now fail2ban
systemctl restart fail2ban

# 서버 안쪽 방화벽(바깥은 Lightsail 방화벽이 한 겹 더 막음). SSH를 먼저 허용해야 잠기지 않음.
ufw allow OpenSSH
ufw default deny incoming
ufw default allow outgoing
ufw --force enable

# 메모리가 갑자기 모자랄 때를 위한 1GB 예비 공간(평소엔 거의 안 쓰게 swappiness 10)
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/90-joobi.conf && sysctl -q --system

# Docker 공식 저장소
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" > /etc/apt/sources.list.d/docker.list
apt-get update -q
apt-get -yq install docker-ce docker-ce-cli containerd.io docker-compose-plugin
# 컨테이너 로그가 디스크를 채우지 않게
cat > /etc/docker/daemon.json <<'X'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }
X
systemctl restart docker
usermod -aG docker ubuntu

echo "== 결과 =="
lsb_release -ds; docker --version; docker compose version
ufw status | head -5
fail2ban-client status sshd | grep -E 'Currently|Total' || true
swapon --show; free -m | head -2
[ -f /var/run/reboot-required ] && echo "재부팅 필요: 커널 업데이트" || echo "재부팅 불필요"
