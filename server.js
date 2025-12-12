const net = require("net");     // built-in, tidak perlu npm
const axios = require("axios"); // perlu install

const LARAVEL_API = "http://127.0.0.1:8000/api/gps/save";

// Menyimpan socket berdasarkan IMEI
let deviceSockets = {};

function isGT06(hex) {
    return hex.startsWith("7878") || hex.startsWith("7979");
}

// Parse IMEI (Login packet)
function parseIMEI(hex) {
    if (hex.substr(6, 2) !== "01") return null;

    const imeiHex = hex.substring(8, 8 + 16);
    let imei = "";

    for (let i = 0; i < imeiHex.length; i += 2) {
        imei += String.fromCharCode(parseInt(imeiHex.substr(i, 2), 16));
    }

    return imei;
}

// Parse lokasi GT06
function parseLocation(buffer) {
    try {
        const latRaw = buffer.readUInt32BE(13);
        const lngRaw = buffer.readUInt32BE(17);
        const speed = buffer[21];

        return {
            lat: latRaw / 1800000,
            lng: lngRaw / 1800000,
            speed
        };
    } catch (err) {
        return null;
    }
}

const server = net.createServer(socket => {
    console.log("📡 Perangkat terhubung:", socket.remoteAddress);

    socket.on("data", async data => {
        const hex = data.toString("hex");
        console.log("RAW:", hex);

        if (!isGT06(hex)) {
            console.log("❌ Bukan packet GT06");
            return;
        }

        // 1️⃣ Login packet
        const imei = parseIMEI(hex);
        if (imei) {
            deviceSockets[imei] = socket;
            console.log("🔑 Login IMEI:", imei);

            // Wajib: balasan login untuk GT06
            const reply = Buffer.from("787805010001d9dc0d0a", "hex");
            socket.write(reply);

            return;
        }

        // 2️⃣ Data GPS
        const gps = parseLocation(data);
        if (!gps) {
            console.log("❌ Bukan paket lokasi");
            return;
        }

        console.log("📍 Lokasi diterima:", gps);

        const currentIMEI = Object.keys(deviceSockets)
            .find(key => deviceSockets[key] === socket);

        if (!currentIMEI) {
            console.log("⚠ Perangkat belum login IMEI");
            return;
        }

        // 3️⃣ Kirim ke API Laravel
        try {
            await axios.post(LARAVEL_API, {
                imei: currentIMEI,
                lat: gps.lat,
                lng: gps.lng,
                speed: gps.speed,
                time: new Date()
            });

            console.log("✔ Data dikirim:", currentIMEI);
        } catch (err) {
            console.log("❌ Gagal kirim API:", err.message);
        }
    });

    socket.on("close", () => console.log("❗ Perangkat terputus"));
    socket.on("error", err => console.log("⚠ Error:", err.message));
});

server.listen(7000, () => {
    console.log("🚀 GT06 TCP Server berjalan di port 7000...");
});
