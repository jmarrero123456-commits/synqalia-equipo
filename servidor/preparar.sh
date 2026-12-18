#!/usr/bin/env bash
# Prepara un servidor Ubuntu 24.04 recién creado (OVHcloud u otro proveedor de la UE) para los robots.
# Uso, como root o con sudo, UNA sola vez:  bash preparar.sh "ssh-ed25519 AAAA... tu-clave-publica"
# Qué hace: usuario «robots», acceso SSH solo con clave (sin contraseña ni root), cortafuegos que solo deja
# entrar SSH, bloqueo de intentos fallidos, actualizaciones de seguridad automáticas, hora de Madrid y Docker.
set -euo pipefail
CLAVE="${1:-}"
[ -n "$CLAVE" ] || { echo "Falta tu clave pública SSH como primer argumento"; exit 1; }
[ "$(id -u)" = 0 ] || { echo "Ejecútalo con sudo"; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y ufw fail2ban unattended-upgrades ca-certificates curl git

timedatectl set-timezone Europe/Madrid

# Usuario de trabajo con tu clave
id robots >/dev/null 2>&1 || adduser --disabled-password --gecos "" robots
usermod -aG sudo robots
install -d -m 700 -o robots -g robots /home/robots/.ssh
echo "$CLAVE" > /home/robots/.ssh/authorized_keys
chown robots:robots /home/robots/.ssh/authorized_keys && chmod 600 /home/robots/.ssh/authorized_keys
# sudo sin contraseña solo porque el usuario no tiene contraseña (entra solo con clave)
echo "robots ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/robots && chmod 440 /etc/sudoers.d/robots

# SSH: solo con clave, sin root
cat > /etc/ssh/sshd_config.d/10-robots.conf <<'CONF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AllowUsers robots
CONF
systemctl restart ssh || systemctl restart sshd

# Cortafuegos: no entra nada salvo SSH
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw --force enable
systemctl enable --now fail2ban

# Parches de seguridad automáticos (reinicia a las 04:30 si hace falta)
dpkg-reconfigure -f noninteractive unattended-upgrades
cat > /etc/apt/apt.conf.d/52robots <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
CONF

# Docker (repositorio oficial)
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
usermod -aG docker robots
# Docker no debe abrir puertos saltándose el cortafuegos: los robots no publican ninguno.

install -d -o robots -g robots /srv/robots
echo "Listo. Entra a partir de ahora con:  ssh robots@<IP-del-servidor>"
