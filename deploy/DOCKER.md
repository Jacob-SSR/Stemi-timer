# ติดตั้ง Docker บนเซิร์ฟเวอร์ · พอร์ต 9300

ใช้ Docker Engine และ Docker Compose v2 บนเซิร์ฟเวอร์ Linux ไม่ต้องติดตั้ง Node.js, PHP หรือ MySQL เพิ่มสำหรับตัวแอป ฐาน HOSxP ใช้ฐานเดิมผ่านเครือข่าย

```bash
git clone https://github.com/Jacob-SSR/Stemi-timer.git
cd Stemi-timer
cp .env.example .env
# แก้ .env ให้ตรงกับโรงพยาบาล
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 stemi
```

เปิด `http://<SERVER-IP>:9300` ค่าเริ่มต้นเป็นโหมดข้อมูลตัวอย่าง พอร์ต host และคอนเทนเนอร์เป็น **9300** แอปฟัง `0.0.0.0` ภายในคอนเทนเนอร์และรันเป็นผู้ใช้ `node` ไม่ใช่ root มี healthcheck ตรวจหน้าเว็บ (ไม่ได้ตรวจฐาน HOSxP)

## เปิดใช้ข้อมูลจริง

ตั้งค่าใน `.env`:

```dotenv
STEMI_DEMO=false
STEMI_ACCESS_TOKEN=ตั้งรหัสเข้าใช้งานที่ยาวและคาดเดายาก
HOSXP_HOST=IP_ของฐาน_HOSxP
HOSXP_DATABASE=hos
HOSXP_USER=stemi_ro
HOSXP_PASSWORD=รหัสผ่านฐานข้อมูล
```

กำหนด `HOSXP_PORT`, `HOSXP_CHARSET`, รหัส EKG/ยา/Lab และชื่อโรงพยาบาลตาม `.env.example` ใช้บัญชี HOSxP ที่มีสิทธิ์ SELECT เท่านั้น `localhost` ในคอนเทนเนอร์หมายถึงคอนเทนเนอร์เอง ให้ใช้ IP/DNS ที่เข้าถึงฐาน HOSxP ได้จาก Docker และอนุญาตการเชื่อมต่อจากเซิร์ฟเวอร์ที่ฐานข้อมูล/firewall

```bash
docker compose up -d
```

หลังเปลี่ยน `.env` ใช้คำสั่งข้างบนเพื่อสร้างคอนเทนเนอร์ใหม่ (`restart` อย่างเดียวไม่โหลด environment ใหม่) จากนั้นเข้าสู่ระบบและใช้หน้าตรวจการเชื่อมต่อ HOSxP ตรวจค่าจริง

จำกัดพอร์ต 9300 ให้เครือข่ายโรงพยาบาลที่ firewall สำหรับข้อมูลจริงใช้ HTTPS ผ่าน reverse proxy หาก proxy อยู่บน host เดียวกัน ตั้ง `STEMI_BIND_IP=127.0.0.1` และเปลี่ยน `proxy_pass` ใน `deploy/nginx.conf.example` เป็น `http://127.0.0.1:9300` หากเปิดตรงใน LAN ใช้ `STEMI_BIND_IP=0.0.0.0` หรือ IP ของ interface ที่ต้องการ

## ข้อมูลถาวรและอัปเดต

SQLite อยู่ใน named volume `stemi-data` ที่ `/app/data` รวมไฟล์ WAL/SHM ไม่อยู่ใน image หรือ Git อย่าใช้หลาย replica หรือแชร์ไฟล์ SQLite ผ่าน NFS

```bash
git pull --ff-only
docker compose up -d --build
```

ใช้โฟลเดอร์เดิมหรือ Compose project name เดิมเสมอเพื่อให้ใช้ volume เดิม คำสั่ง `docker compose down` คงข้อมูลไว้ แต่ **อย่าใช้ `docker compose down -v`** เพราะจะลบข้อมูลและ backup volumes สำรองก่อนอัปเดตทุกครั้ง

## สำรองและกู้คืน

สำรองด้วย SQLite consistent snapshot ขณะเปิดแอปได้ Node.js 24 รันสคริปต์ TypeScript นี้ได้โดยตรง ไม่ต้องมี tsx ใน image:

```bash
backup="stemi-$(date +%Y%m%d-%H%M%S).sqlite"
docker compose exec -T stemi node scripts/backup.ts "/app/backups/$backup"
mkdir -p backups
docker compose cp "stemi:/app/backups/$backup" "./backups/$backup"
```

เก็บสำเนาออกนอกเซิร์ฟเวอร์ด้วย โดยจำกัดสิทธิ์เพราะมีข้อมูลผู้ป่วย ไฟล์ใน `/app/backups` เก็บใน volume แยกและไม่ถูกเสิร์ฟผ่านเว็บ

กู้คืนเมื่อจำเป็น (เก็บสำเนาฐานปัจจุบันก่อน):

```bash
docker compose stop stemi
docker compose run --rm --no-deps --entrypoint sh stemi -c 'mkdir -p /app/data/pre-restore; for f in /app/data/stemi.sqlite*; do [ ! -f "$f" ] || mv "$f" /app/data/pre-restore/; done'
# ใช้ snapshot ที่ต้องการแทนไฟล์ตัวอย่างนี้
docker compose cp ./backups/stemi-snapshot.sqlite stemi:/app/data/stemi.sqlite
# docker compose cp อาจสร้างไฟล์เป็น root ให้คืนสิทธิ์ก่อนเริ่มแอป
docker compose run --rm --no-deps --user root --cap-add CHOWN --entrypoint chown stemi node:node /app/data/stemi.sqlite
docker compose up -d
```

ย้ายชุด `pre-restore` ออกไปเก็บที่ปลอดภัยก่อนกู้คืนครั้งถัดไปเพื่อไม่ให้ทับสำเนาเดิม
