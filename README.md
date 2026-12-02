# AH-SLAP!

**AH-SLAP!** is a community-based carpooling web application designed to connect people living in the same area or belonging to the same community so they can easily offer and request rides.

Instead of relying on messy group chats or commercial apps, AH-SLAP! provides a dedicated, volunteer-driven platform for getting from point A to point B - with built-in moderation to keep each community supervised by a specified admin. While the core focus is carpooling, the system is designed with extensibility in mind so other community-based services can be added in the future.

## Why AH-SLAP! & Who Is It For?

Finding a ride within a local community (such as neighborhoods, campuses, or regional groups) usually happens in cluttered WhatsApp groups where relevant messages get buried quickly. At the same time, public carpooling platforms often lack trust and accountability.

AH-SLAP! is built for **local communities and their admins** who want:
- **Relevant matches without the noise:** The server filters ride offers and requests by route and time window, while still letting users choose the ride that fits them best.
- **A trusted environment:** Communities are closed and moderated. Admins review and approve join requests, monitor ongoing rides, and handle user complaints.
- **Zero commercial friction:** The platform is non-commercial and volunteer-based. Once a match is made, users receive each other's contact details to coordinate logistics directly off-platform.

## Core Features

- **User Accounts & Community Membership:** Users register with email verification and apply to join specific communities, pending admin approval.
- **Ride Offers & Requests:** Approved members can post available rides (including route, time, and empty seats) or request a ride they need.
- **Smart Filtering & Community Feed:** Users can browse active posts filtered by route and time window, and react to or accept relevant rides.
- **Notifications:** Alerts for both users (ride matches, updates, cancellations) and admins (new join requests, incoming complaints).
- **Safety & Moderation Tools:** Users can file complaints about rule violations, and admins have a dedicated dashboard to review feedback, monitor active rides, and remove problematic members.

## Tech Stack & Architecture

AH-SLAP! follows a client-server architecture communicating over a REST API:

- **Frontend:** React, TypeScript, Vite, React Router
- **Backend:** Node.js, Express, TypeScript, `bcryptjs` (password hashing)
- **Database:** PostgreSQL
- **Testing:**
  - Backend: Jest & Supertest
  - Frontend: Vitest & React Testing Library
- **DevOps & Deployment:** GitHub Actions (CI pipeline for build and automated tests) and Nginx on Ubuntu Server

## Project Structure

```text
AH-SLAP/
├── client/          # React + TypeScript frontend (Vite)
├── server/          # Node.js + Express + TypeScript backend & API tests
```
## How to Set Up Ah-Slap!

### Prerequisites

* A clean **Ubuntu** server (22.04 LTS recommended - the project was built and tested in 22.04 LTS)
* A user account with `sudo` privileges

### 1. Install System Packages, Node.js, PostgreSQL, Nginx & PM2

Update your system packages and install the required dependencies.

```bash
# Update system packages and install core dependencies
sudo apt update && sudo apt upgrade -y
sudo apt install -y git nginx postgresql postgresql-contrib curl ufw

# Install Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Install PM2 globally
sudo npm install -g pm2
```

### 2. Create PostgreSQL User & Database

Set up a dedicated database user and database for the application.

> **Note:** Replace `## 1. Install System Packages, Node.js, PostgreSQL, Nginx & PM2

Update your system packages and install the required dependencies, including **Node.js 22 LTS** and **PM2** for process management.

```bash
# Update system packages and install core dependencies
sudo apt update && sudo apt upgrade -y
sudo apt install -y git nginx postgresql postgresql-contrib curl ufw

# Install Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Install PM2 globally
sudo npm install -g pm2
```

## 2. Create PostgreSQL User & Database

Set up a dedicated database user and database for the application.

> **Note:** Replace `CHOOSE_STRONG_PASSWORD` with a secure password before running the commands below.

```bash
sudo -u postgres psql -c "CREATE USER ahslap_user WITH PASSWORD 'CHOOSE_STRONG_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE ahslap_db OWNER ahslap_user;"
```

> **Note:** These commands might output some warnings, ignore them.

## 3. Set Up Shared Team Directory & Linux Group

Create a shared group and directory structure under `/var/www/ah-slap` with proper permissions (`2775` ensures new files inherit the `ahslap` group).

```bash
sudo groupadd -f ahslap
sudo usermod -aG ahslap $USER
sudo mkdir -p /var/www/ah-slap/html
sudo chown -R $USER:ahslap /var/www/ah-slap
sudo chmod -R 2775 /var/www/ah-slap
```

> **Important:** Log out (`exit`) and SSH back into your server once so the new `ahslap` group membership takes effect.

## 4. Clone Repository, Install Dependencies & Run Initial Deploy

Clone the repository, install required Node.js packages (`express` and `bcryptjs`), configure your environment variables, and run the deployment script.

```bash
# Clone the repository (replace <your-github-repo-url> with your actual repo URL)
git clone <your-github-repo-url> /var/www/ah-slap/repo
cd /var/www/ah-slap/repo

# Install Express and bcryptjs in the server directory
cd server && npm install express bcryptjs && cd ..

# Copy the example environment file
cp server/.env.example server/.env
```

Open `server/.env` in your preferred text editor (e.g., `nano server/.env`) and update the `DATABASE_URL` with the password you set in **Step 2**:

```env
DATABASE_URL=postgres://ahslap_user:CHOOSE_STRONG_PASSWORD@127.0.0.1:5432/ahslap_db
```

Make the deployment script executable and run the initial deployment:

```bash
chmod +x deploy/deploy.sh
./deploy/deploy.sh main
```

## 5. Persist PM2 Across Server Reboots

Configure PM2 to automatically restart your application if the server reboots:

```bash
pm2 save
pm2 startup
```

> **Action Required:** Copy and run the single `sudo env PATH=...` command printed in the terminal output by `pm2 startup`.

## 6. Configure Nginx Reverse Proxy & UFW Firewall

Enable the Nginx site configuration for **Ah-Slap!**, test the syntax, and configure the firewall to allow SSH and HTTP traffic.

```bash
# Link Nginx configuration and disable default site
sudo cp /var/www/ah-slap/repo/deploy/nginx-ahslap.conf /etc/nginx/sites-available/ahslap
sudo ln -sf /etc/nginx/sites-available/ahslap /etc/nginx/sites-enabled/ahslap
sudo rm -f /etc/nginx/sites-enabled/default

# Test configuration and reload Nginx
sudo nginx -t && sudo systemctl reload nginx

# Enable UFW firewall allowing only SSH (port 22) and HTTP (port 80)
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx HTTP'
sudo ufw --force enable
```

## 7. Verification

Verify that the API is running and accessible through Nginx:

```bash
curl -i http://localhost/api/health
```

If everything is configured properly, you should receive an `HTTP/1.1 200 OK` response.CHOOSE_STRONG_PASSWORD` with a secure password before running the commands below.

```bash
sudo -u postgres psql -c "CREATE USER ahslap_user WITH PASSWORD 'CHOOSE_STRONG_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE ahslap_db OWNER ahslap_user;"
```

### 3. Set Up Shared Team Directory & Linux Group

Create a shared group and directory structure under `/var/www/ah-slap` with proper permissions (`2775` ensures new files inherit the `ahslap` group).

```bash
sudo groupadd -f ahslap
sudo usermod -aG ahslap $USER
sudo mkdir -p /var/www/ah-slap/html
sudo chown -R $USER:ahslap /var/www/ah-slap
sudo chmod -R 2775 /var/www/ah-slap
```

> **Important:** You will now need to log out (`exit`) and SSH back into your server

### 4. Clone Repository, Install Dependencies & Run Initial Deploy

Clone the repository, install required Node.js packages (`express` and `bcryptjs`), configure your environment variables, and run the deployment script.

```bash
# Clone the repository
git clone https://github.com/ah-slap/AH-SLAP.git /var/www/ah-slap/repo
cd /var/www/ah-slap/repo

# Install Express and bcryptjs in the server directory
cd server && npm install express bcryptjs && cd ..

# Copy the example environment file
cp server/.env.example server/.env
```

Open `server/.env` in your preferred text editor (e.g., `nano server/.env`) and update the `DATABASE_URL` with the password you set in **Step 2**:

```env
DATABASE_URL=postgres://ahslap_user:<THE_PASSWORD_FROM_STEP_2>@127.0.0.1:5432/ahslap_db
```

Make the deployment script executable and run the initial deployment:

```bash
chmod +x deploy/deploy.sh
./deploy/deploy.sh main
```

### 5. Configure PM2 To Auto-start On Reboot

Configure PM2 to automatically restart your application if the server reboots:

```bash
pm2 save
pm2 startup
```

> **Action Required:** Running these 2 commands should output a command: `sudo env PATH=...`, copy and run it.

### 6. Configure Nginx Reverse Proxy & UFW Firewall

Enable the Nginx site configuration for **Ah-Slap!**, test the syntax, and configure the firewall to allow SSH and HTTP traffic.

```bash
# Link Nginx configuration and disable default site
sudo cp /var/www/ah-slap/repo/deploy/nginx-ahslap.conf /etc/nginx/sites-available/ahslap
sudo ln -sf /etc/nginx/sites-available/ahslap /etc/nginx/sites-enabled/ahslap
sudo rm -f /etc/nginx/sites-enabled/default

# Test configuration and reload Nginx
sudo nginx -t && sudo systemctl reload nginx

# Enable UFW firewall allowing only SSH (port 22) and HTTP (port 80)
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx HTTP'
sudo ufw --force enable
```

### 7. Verification

Verify that the API is running and accessible through Nginx:

```bash
curl -i http://localhost/api/health
```

If everything is configured properly, you should receive an `HTTP/1.1 200 OK` response.

You can now open the application in your web browser by navigating to http://[your-server-ip].






## The Team

- Tair Kochavi
- Maayan Luzon
- Itay Richardson
- Itay Bublil
- Tamar Abudi
- Guy Nahum
- Amit Chayko
- Yuval Madhala
