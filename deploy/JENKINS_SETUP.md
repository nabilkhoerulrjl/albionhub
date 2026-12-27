# Jenkins Multibranch & VPS Setup Guide (`jenkins.qwerty.ai.id`)

## 1. Berikan Akses Docker & Nginx Reload ke User `jenkins` di VPS
Jalankan sekali di VPS Ubuntu (`rizqi@VM-0-4-ubuntu`):
```bash
sudo usermod -aG docker jenkins
sudo systemctl restart jenkins

# Buat file map untuk dynamic feature previews
sudo touch /etc/nginx/conf.d/albionhub-previews.map
sudo chown jenkins:www-data /etc/nginx/conf.d/albionhub-previews.map
sudo chmod 644 /etc/nginx/conf.d/albionhub-previews.map

# Izinkan Jenkins reload Nginx tanpa password (hanya nginx -t & reload)
echo "jenkins ALL=(ALL) NOPASSWD: /usr/sbin/nginx -t, /bin/systemctl reload nginx" | sudo tee /etc/sudoers.d/jenkins-nginx
sudo chmod 440 /etc/sudoers.d/jenkins-nginx
```

## 2. Pasang Konfigurasi Host Nginx & DNS
Tambahkan DNS A-record mengarah ke IP VPS kamu:
- `albionhub.qwerty.ai.id` (Production — `master` → `8100`)
- `staging.albionhub.qwerty.ai.id` (Staging — `feature/development` → `8101`)
- `release.albionhub.qwerty.ai.id` (Release — `release/*` → `8102`)
- `*.preview.albionhub.qwerty.ai.id` (Feature Previews — `feature/<nama-fitur>` → `8110–8199`)

Aktifkan config Nginx:
```bash
sudo cp deploy/nginx/albionhub.conf /etc/nginx/sites-available/albionhub.conf
sudo ln -sf /etc/nginx/sites-available/albionhub.conf /etc/nginx/sites-enabled/albionhub.conf
sudo nginx -t && sudo systemctl reload nginx
```
*(Untuk HTTPS, jalankan `sudo certbot --nginx -d albionhub.qwerty.ai.id -d staging.albionhub.qwerty.ai.id -d release.albionhub.qwerty.ai.id`, dan gunakan DNS-01 challenge untuk wildcard `*.preview.albionhub.qwerty.ai.id`.)*

## 3. Buat Job Multibranch Pipeline di `https://jenkins.qwerty.ai.id`
1. **New Item** → nama: `albionhub` → pilih **Multibranch Pipeline** → **OK**.
2. **Branch Sources** → **Add source** → pilih **Git** / **GitHub** / **GitLab**:
   - Masukkan URL repository project AlbionHub + credentials.
   - **Behaviors**: pastikan **Discover branches** aktif (All branches).
3. **Build Configuration**:
   - Mode: **by Jenkinsfile**
   - Script Path: `Jenkinsfile`
4. **Scan Multibranch Pipeline Triggers**:
   - Aktifkan webhook dari GitHub/GitLab (`https://jenkins.qwerty.ai.id/multibranch-webhook-trigger/invoke?token=albionhub` atau GitHub Hook) agar setiap `git push` otomatis build & deploy branch-nya!

## 4. Bersihkan Preview Feature Setelah Di-Merge
Saat branch `feature/refining` selesai dan sudah di-merge ke `feature/development`:
```bash
./deploy/cleanup-feature.sh refining
```
