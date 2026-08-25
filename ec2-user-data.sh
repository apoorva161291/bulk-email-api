#!/bin/bash
set -e

# Log everything to /var/log/user-data.log so you can debug if something fails
exec > >(tee /var/log/user-data.log) 2>&1
echo "Starting instance bootstrap: $(date)"

# Update system packages
apt-get update -y
apt-get upgrade -y

# --- Docker ---
apt-get install -y docker.io docker-compose-v2
systemctl enable --now docker
usermod -aG docker ubuntu

# --- Nginx ---
apt-get install -y nginx
systemctl enable --now nginx

# --- Certbot (for free TLS certs via Let's Encrypt) ---
apt-get install -y certbot python3-certbot-nginx

# --- Optional: install git in case you're cloning a repo ---
apt-get install -y git

echo "Bootstrap complete: $(date)"
echo "Docker version: $(docker --version)"
echo "Nginx version: $(nginx -v 2>&1)"
echo "Certbot version: $(certbot --version)"
