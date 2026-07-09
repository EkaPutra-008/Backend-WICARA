// 1. Konfigurasi Firebase (GANTI DENGAN KREDENSIAL ASLI)
const firebaseConfig = {
  apiKey: "AIzaSyCXWGvpoFdIYK1TFWXyMf9UJDpAgPLHmLg",
  authDomain: "wicara-mvp.firebaseapp.com",
  databaseURL: "https://wicara-mvp-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "wicara-mvp",
  storageBucket: "wicara-mvp.firebasestorage.app",
  messagingSenderId: "586201738273",
  appId: "1:586201738273:web:f03bdbea9c03be57230760",
  measurementId: "G-26C6GV70RK"
};
firebase.initializeApp(firebaseConfig);
const db = firebase.database();

// 2. Fungsi Helper untuk Nama Posisi (SPOK)
function namaRole(index) {
    const roles = ["Subjek", "Predikat", "Objek", "Keterangan 1", "Keterangan 2"];
    return roles[index] || "Tidak diketahui";
}

// 3. Tarik Data Sekali (One-Time Read) untuk MVP
db.ref('/students').once('value').then((snapshot) => {
    const data = snapshot.val();
    if (!data) {
        document.getElementById('status').innerText = "Belum ada data percobaan.";
        return;
    }
    
    document.getElementById('status').style.display = 'none';
    document.getElementById('dashboard').style.display = 'flex';
    
    prosesDataDanRender(data);
}).catch((error) => {
    console.error("Firebase Error:", error);
    document.getElementById('status').innerText = "Gagal mengambil data.";
});

function prosesDataDanRender(studentsData) {
    let totalAttempts = 0;
    let percobaanPertamaBenar = 0;
    let percobaanPertamaSalah = 0;
    let errorPerPosisi = [0, 0, 0, 0, 0]; // Index 0-4
    
    let semuaSiswa = [];

    // Looping data JSON Firebase
    for (const [uid, studentInfo] of Object.entries(studentsData)) {
        if (!studentInfo.attempts) continue;
        
        const attemptsArr = Object.values(studentInfo.attempts);
        totalAttempts += attemptsArr.length;
        semuaSiswa.push({ uid, attempts: attemptsArr });

        // Evaluasi untuk Grafik Pie (Hanya Percobaan Pertama)
        const p1 = attemptsArr.find(a => a.attempt_number === 1);
        if (p1) {
            if (p1.is_correct) percobaanPertamaBenar++;
            else percobaanPertamaSalah++;
        }

        // Evaluasi untuk Grafik Bar (Posisi Mismatched)
        attemptsArr.forEach(attempt => {
            if (attempt.mismatched_positions && Array.isArray(attempt.mismatched_positions)) {
                attempt.mismatched_positions.forEach(pos => {
                    if(pos >= 0 && pos < 5) errorPerPosisi[pos]++;
                });
            }
        });
    }

    // Update label transparansi "N" sampel
    document.getElementById('pie-n-sample').innerText = `(N=${percobaanPertamaBenar + percobaanPertamaSalah} siswa)`;
    document.getElementById('bar-n-sample').innerText = `(N=${totalAttempts} percobaan)`;

    // Render Grafik Chart.js
    renderPieChart(percobaanPertamaBenar, percobaanPertamaSalah);
    renderBarChart(errorPerPosisi);

    // Jalankan Rule-Based Expert System
    jalankanExpertSystem(semuaSiswa, totalAttempts, errorPerPosisi);
}

// 4. Implementasi Grafik (Chart.js)
function renderPieChart(benar, salah) {
    const ctx = document.getElementById('pieChart').getContext('2d');
    new Chart(ctx, {
        type: 'pie',
        data: {
            labels: ['Benar di Percobaan 1', 'Salah di Percobaan 1'],
            datasets: [{
                data: [benar, salah],
                backgroundColor: ['#22c55e', '#ef4444']
            }]
        }
    });
}

function renderBarChart(errorData) {
    const ctx = document.getElementById('barChart').getContext('2d');
    new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Subjek (0)', 'Predikat (1)', 'Objek (2)', 'Ket 1 (3)', 'Ket 2 (4)'],
            datasets: [{
                label: 'Jumlah Kesalahan Posisi',
                data: errorData,
                backgroundColor: '#f59e0b'
            }]
        },
        options: { scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
    });
}

// ==========================================
// 5. RULE-BASED EXPERT SYSTEM (3 DIMENSI)
// ==========================================
function jalankanExpertSystem(semuaSiswa, totalAttempts, errorPerPosisi) {
    const container = document.getElementById('insight-container');
    container.innerHTML = ''; // Kosongkan container

    semuaSiswa.forEach(siswa => {
        const attempts = siswa.attempts;
        let insightHTML = `<strong>Siswa ${siswa.uid}</strong><ul>`;

        // Dimensi A: Threshold Individual (Misal batas error = 2)
        const posisiSeringSalah = 1; // Contoh: Predikat
        const ruleA = rekomendasiThreshold(attempts, posisiSeringSalah, 2);
        if (ruleA) insightHTML += `<li><strong>Threshold:</strong> ${ruleA}</li>`;

        // Dimensi B: Tren Waktu
        const ruleB = rekomendasiTren(attempts);
        insightHTML += `<li><strong>Tren:</strong> ${ruleB}</li>`;

        // Dimensi C: Kohort Kelas (Bandingkan error siswa vs rata-rata kelas)
        // Hitung rata-rata error kelas (total error / total attempts)
        const rataRataKelas = totalAttempts > 0 ? (errorPerPosisi.reduce((a,b)=>a+b,0) / totalAttempts) : 0;
        const errorSiswa = attempts.reduce((acc, curr) => acc + (curr.mismatched_positions ? curr.mismatched_positions.length : 0), 0);
        const errRateSiswa = errorSiswa / attempts.length;
        
        const ruleC = rekomendasiKohort(errRateSiswa, rataRataKelas, posisiSeringSalah);
        insightHTML += `<li><strong>Kohort:</strong> ${ruleC}</li>`;

        insightHTML += `</ul>`;
        
        const div = document.createElement('div');
        div.className = 'insight-box';
        div.innerHTML = insightHTML;
        container.appendChild(div);
    });
}

function rekomendasiThreshold(attemptsSiswa, posisi, batas) {
    const errorCount = attemptsSiswa.filter(a => a.mismatched_positions && a.mismatched_positions.includes(posisi)).length;
    if (errorCount > batas) {
        return `Siswa membutuhkan pengayaan materi visual terkait posisi ${namaRole(posisi)}.`;
    }
    return null;
}

function rekomendasiTren(attemptsSiswa) {
    if (attemptsSiswa.length < 2) return "Data belum cukup untuk melihat tren (minimal 2 percobaan).";
    
    const separuh = Math.floor(attemptsSiswa.length / 2);
    const errRateAwal = errorRate(attemptsSiswa.slice(0, separuh));
    const errRateAkhir = errorRate(attemptsSiswa.slice(separuh));
    
    if (errRateAkhir < errRateAwal) return "Menunjukkan tren perbaikan kognitif.";
    if (errRateAkhir > errRateAwal) return "Perlu perhatian — tren kesalahan memburuk.";
    return "Stagnan, belum ada perubahan pemahaman yang signifikan.";
}

function errorRate(attemptsArray) {
    if (attemptsArray.length === 0) return 0;
    const salah = attemptsArray.filter(a => !a.is_correct).length;
    return salah / attemptsArray.length;
}

function rekomendasiKohort(errRateSiswa, errRateRataRataKelas, posisi) {
    if (errRateSiswa > errRateRataRataKelas * 1.5) {
        return `Siswa jauh di atas rata-rata kelas untuk error struktur kalimat — prioritaskan pendekatan individual.`;
    }
    return `Kesalahan ini umum di kelas — pertimbangkan pengajaran ulang klasikal.`;
}