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

// 3. Tarik Data Sekali (One-Time Read) untuk Dashboard & Management
function fetchClassroomData() {
    db.ref('/students').once('value').then((snapshot) => {
        const data = snapshot.val() || {};
        
        document.getElementById('status').style.display = 'none';
        document.getElementById('dashboard').style.display = 'grid';
        
        prosesDataDanRender(data);
    }).catch((error) => {
        console.error("Firebase Error:", error);
        document.getElementById('status').innerText = "Gagal mengambil data.";
    });
}

async function ensureTeacherSession() {
    try {
        const response = await fetch('/api/auth/teacher-session');
        if (!response.ok) {
            window.location.href = '/teacher-login.html';
            return false;
        }
        return true;
    } catch {
        window.location.href = '/teacher-login.html';
        return false;
    }
}

// Start
ensureTeacherSession().then((ok) => {
    if (ok) fetchClassroomData();
});

function prosesDataDanRender(studentsData) {
    let totalAttempts = 0;
    let percobaanPertamaBenar = 0;
    let percobaanPertamaSalah = 0;
    let errorPerPosisi = [0, 0, 0, 0, 0]; // Index 0-4
    
    let semuaSiswa = [];

    // Looping data JSON Firebase
    for (const [uid, studentInfo] of Object.entries(studentsData)) {
        const attempts = studentInfo.attempts;
        const attemptsArr = attempts ? Object.values(attempts) : [];
        
        if (attemptsArr.length > 0) {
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
    }

    // Update label transparansi "N" sampel
    document.getElementById('pie-n-sample').innerText = `(N=${percobaanPertamaBenar + percobaanPertamaSalah} siswa)`;
    document.getElementById('bar-n-sample').innerText = `(N=${totalAttempts} percobaan)`;

    // Render Grafik Chart.js
    renderPieChart(percobaanPertamaBenar, percobaanPertamaSalah);
    renderBarChart(errorPerPosisi);

    // Render Student List & QR Code Action Handler
    renderStudentManagement(studentsData);

    // Jalankan Rule-Based Expert System
    jalankanExpertSystem(semuaSiswa, totalAttempts, errorPerPosisi);
}

// 4. Implementasi Grafik (Chart.js)
let pieChartInstance = null;
function renderPieChart(benar, salah) {
    const ctx = document.getElementById('pieChart').getContext('2d');
    if (pieChartInstance) pieChartInstance.destroy();
    
    // Fallback if N=0
    const isZero = (benar === 0 && salah === 0);
    const dataValues = isZero ? [1] : [benar, salah];
    const dataLabels = isZero ? ['Belum Ada Percobaan'] : ['Benar di Percobaan 1', 'Salah di Percobaan 1'];
    const bgColors = isZero ? ['#e2e8f0'] : ['#10b981', '#f43f5e'];

    pieChartInstance = new Chart(ctx, {
        type: 'pie',
        data: {
            labels: dataLabels,
            datasets: [{
                data: dataValues,
                backgroundColor: bgColors,
                borderWidth: 2,
                borderColor: '#ffffff'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        font: {
                            family: 'Inter',
                            size: 11
                        },
                        boxWidth: 12,
                        padding: 15
                    }
                }
            }
        }
    });
}

let barChartInstance = null;
function renderBarChart(errorData) {
    const ctx = document.getElementById('barChart').getContext('2d');
    if (barChartInstance) barChartInstance.destroy();
    barChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Subjek', 'Predikat', 'Objek', 'Keterangan 1', 'Keterangan 2'],
            datasets: [{
                label: 'Jumlah Kesalahan Posisi',
                data: errorData,
                backgroundColor: '#3b82f6',
                borderRadius: 8,
                borderSkipped: false,
                barThickness: 24
            }]
        },
        options: { 
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: false
                }
            },
            scales: {
                x: {
                    grid: {
                        display: false
                    },
                    ticks: {
                        font: {
                            family: 'Inter',
                            size: 11
                        }
                    }
                },
                y: { 
                    beginAtZero: true, 
                    grid: {
                        color: '#f1f5f9'
                    },
                    ticks: { 
                        stepSize: 1,
                        font: {
                            family: 'Inter',
                            size: 11
                        }
                    } 
                } 
            } 
        }
    });
}

// ==========================================
// 5. MANAJEMEN SISWA & QR CODE MODAL
// ==========================================

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

function getStudentLabel(token, profile) {
    const savedLabel = profile.avatar && profile.avatar.label;
    if (savedLabel) return savedLabel.toString().slice(0, 4).toUpperCase();
    const suffix = token.replace('WCR-', '').slice(-2);
    return suffix ? `S${suffix}` : 'S';
}

function generateDefaultPassword() {
    return `WCR${Math.floor(1000 + Math.random() * 9000)}`;
}

function renderStudentManagement(studentsData) {
    const grid = document.getElementById('student-grid');
    grid.innerHTML = ''; // Clear

    Object.entries(studentsData).forEach(([token, info]) => {
        const profile = info.profile || {};
        const avatar = profile.avatar || { label: getStudentLabel(token, profile), color: '#3B82F6' };
        const avatarColor = avatar.color || '#3B82F6';
        const avatarLabel = getStudentLabel(token, profile);
        const studentName = profile.name || 'Nama belum diisi';
        const className = profile.class_name || 'Kelas belum diisi';
        const password = profile.password || 'Belum ada';
        
        // Count progress completed
        const progress = info.progress || {};
        let completedCount = 0;
        Object.values(progress).forEach(p => {
            if (p.status === 'completed') completedCount++;
        });

        // We assume 21 total levels across all booths as kurikulum limit
        const totalLevels = 21;

        const item = document.createElement('div');
        item.className = 'student-item';
        item.innerHTML = `
            <div class="student-card-top">
                <div class="avatar-badge" style="background-color: ${escapeHtml(avatarColor)};">
                    ${escapeHtml(avatarLabel)}
                </div>
                <div class="student-info">
                    <p class="student-name" title="${escapeHtml(studentName)}">${escapeHtml(studentName)}</p>
                    <p class="student-meta" title="${escapeHtml(className)}">${escapeHtml(className)}</p>
                    <p class="student-token">${escapeHtml(token)}</p>
                    <div class="credential-line">
                        <span class="credential-pill">PW: ${escapeHtml(password)}</span>
                        <span class="progress-pill">${completedCount}/${totalLevels} Lvl</span>
                    </div>
                </div>
            </div>
            <div class="student-divider"></div>
            <div class="student-actions">
                <button class="btn-action-card" title="Tampilkan QR Code" onclick="showQrModal('${escapeHtml(token)}')">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="3" width="6" height="6" rx="1"></rect>
                        <rect x="15" y="3" width="6" height="6" rx="1"></rect>
                        <rect x="3" y="15" width="6" height="6" rx="1"></rect>
                        <path d="M16 16h1v1h-1zm1 1h1v1h-1zm-1 1h1v1h-1zm3-3h1v1h-1zm-1 1h1v1h-1zm1 1h1v1h-1zM16 19h1v1h-1zm3 0h1v1h-1z"></path>
                    </svg>
                    <span>QR</span>
                </button>
                <button class="btn-action-card" title="Edit Siswa" onclick="openEditStudentModal('${escapeHtml(token)}')">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                        <path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                    </svg>
                    <span>Edit</span>
                </button>
                <button class="btn-action-card btn-danger" title="Hapus Siswa" onclick="deleteStudent('${escapeHtml(token)}')">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                    <span>Hapus</span>
                </button>
            </div>
        `;
        grid.appendChild(item);
    });
}

const studentModal = document.getElementById('student-modal');
const studentForm = document.getElementById('student-form');
const studentPasswordInput = document.getElementById('student-password');
const generatedPasswordPreview = document.getElementById('generated-password-preview');
const studentFormError = document.getElementById('student-form-error');

function openStudentModal() {
    const password = generateDefaultPassword();
    studentForm.reset();
    studentPasswordInput.value = password;
    generatedPasswordPreview.innerText = password;
    studentFormError.style.display = 'none';
    studentModal.style.display = 'flex';
}

function closeStudentModal() {
    studentModal.style.display = 'none';
}

// Edit Student Modal Controls
const editStudentModal = document.getElementById('edit-student-modal');
const editStudentForm = document.getElementById('edit-student-form');
const editStudentTokenInput = document.getElementById('edit-student-token');
const editStudentNameInput = document.getElementById('edit-student-name');
const editStudentClassInput = document.getElementById('edit-student-class');
const editStudentPasswordInput = document.getElementById('edit-student-password');
const editStudentNoteInput = document.getElementById('edit-student-note');
const editStudentFormError = document.getElementById('edit-student-form-error');

function openEditStudentModal(token) {
    db.ref(`/students/${token}/profile`).once('value').then((snapshot) => {
        const profile = snapshot.val() || {};
        editStudentTokenInput.value = token;
        editStudentNameInput.value = profile.name || profile.nickname || '';
        editStudentClassInput.value = profile.class_name || profile.className || '';
        editStudentPasswordInput.value = profile.password || '';
        editStudentNoteInput.value = profile.note || '';
        editStudentFormError.style.display = 'none';
        editStudentModal.style.display = 'flex';
    }).catch(err => {
        console.error("Error fetching student details for edit:", err);
        alert("Gagal memuat data siswa.");
    });
}

function closeEditStudentModal() {
    editStudentModal.style.display = 'none';
}

document.getElementById('btn-close-edit-student-modal').addEventListener('click', closeEditStudentModal);
document.getElementById('btn-cancel-edit-student').addEventListener('click', closeEditStudentModal);

editStudentForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const token = editStudentTokenInput.value;
    const name = editStudentNameInput.value.trim();
    const className = editStudentClassInput.value.trim();
    const password = editStudentPasswordInput.value.trim();
    const note = editStudentNoteInput.value.trim();

    if (!name || !className || !password) {
        editStudentFormError.innerText = 'Nama, kelas, dan password wajib diisi.';
        editStudentFormError.style.display = 'block';
        return;
    }

    db.ref(`/students/${token}/profile`).update({
        name: name,
        class_name: className,
        password: password,
        note: note,
        nickname: name
    }).then(() => {
        closeEditStudentModal();
        location.reload();
    }).catch(err => {
        console.error("Error updating student profile:", err);
        editStudentFormError.innerText = 'Gagal menyimpan perubahan.';
        editStudentFormError.style.display = 'block';
    });
});

function buildStudentToken(students) {
    let token = '';
    let isUnique = false;
    while (!isUnique) {
        token = 'WCR-' + Math.floor(10 + Math.random() * 90);
        if (!students[token]) isUnique = true;
    }
    return token;
}

// Generate unique student token and save to database
document.getElementById('btn-add-student').addEventListener('click', openStudentModal);
document.getElementById('btn-close-student-modal').addEventListener('click', closeStudentModal);
document.getElementById('btn-cancel-student').addEventListener('click', closeStudentModal);

studentForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    studentFormError.style.display = 'none';

    const name = studentForm.name.value.trim();
    const className = studentForm.className.value.trim();
    const note = studentForm.note.value.trim();
    const password = studentForm.password.value.trim();

    if (!name || !className || !password) {
        studentFormError.innerText = 'Nama, kelas, dan password wajib diisi.';
        studentFormError.style.display = 'block';
        return;
    }

    try {
        const avatarColors = ['#2563EB', '#0F766E', '#7C3AED', '#B45309', '#BE123C', '#4338CA', '#047857'];
        const snapshot = await db.ref('/students').once('value');
        const students = snapshot.val() || {};
        const token = buildStudentToken(students);
        const avatar = {
            label: getStudentLabel(token, {}),
            color: avatarColors[Math.floor(Math.random() * avatarColors.length)]
        };

        await db.ref(`/students/${token}`).set({
            profile: {
                name,
                class_name: className,
                note,
                password,
                created_at: Date.now(),
                avatar
            },
            attempts: {},
            progress: {}
        });

        closeStudentModal();
        showQrModal(token);
        fetchClassroomData();
    } catch (err) {
        console.error('Error adding student:', err);
        studentFormError.innerText = 'Gagal menambahkan siswa.';
        studentFormError.style.display = 'block';
    }
});
// Delete student
function deleteStudent(token) {
    if (confirm(`Apakah kamu yakin ingin menghapus akun siswa ${token} beserta seluruh data latihannya?`)) {
        db.ref(`/students/${token}`).remove()
            .then(() => location.reload())
            .catch(err => {
                console.error("Error deleting student:", err);
                alert("Gagal menghapus siswa.");
            });
    }
}

// Modal handling
const modal = document.getElementById('qr-modal');
const modalTokenText = document.getElementById('modal-token-text');
const modalPasswordText = document.getElementById('modal-password-text');

function showQrModal(token) {
    modalTokenText.innerText = token;
    db.ref(`/students/${token}/profile/password`).once('value').then((snapshot) => {
        const password = snapshot.val();
        modalPasswordText.innerText = password ? `Password: ${password}` : 'Password belum tersedia';
    });
    modal.style.display = 'flex';
    
    // Draw QR Code on Canvas using library
    const canvas = document.getElementById('qr-canvas');
    QRCode.toCanvas(canvas, token, {
        width: 180,
        margin: 1
    }, function (error) {
        if (error) console.error(error);
    });
}

document.getElementById('btn-close-modal').addEventListener('click', () => {
    modal.style.display = 'none';
});

window.onclick = function(event) {
    if (event.target == modal) modal.style.display = 'none';
    if (event.target == studentModal) closeStudentModal();
};

document.getElementById('btn-logout-teacher').addEventListener('click', async () => {
    await fetch('/api/auth/teacher-logout', { method: 'POST' });
    window.location.href = '/teacher-login.html';
});

// ==========================================
// 6. RULE-BASED EXPERT SYSTEM (3 DIMENSI)
// ==========================================
function jalankanExpertSystem(semuaSiswa, totalAttempts, errorPerPosisi) {
    const container = document.getElementById('insight-container');
    container.innerHTML = ''; // Kosongkan container

    if (semuaSiswa.length === 0) {
        container.innerHTML = '<div class="insight-box">Belum ada data evaluasi pembelajaran yang tercatat dari murid.</div>';
        return;
    }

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
    const errRateAwal = errorRate(attemptsSiswa.slice(0, -separuh));
    const errRateAkhir = errorRate(attemptsSiswa.slice(-separuh));
    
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



