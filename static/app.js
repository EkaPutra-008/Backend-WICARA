// Cache for classroom data loaded from the secure server API
let globalClassroomData = {};
let currentSelectedClass = 'semua';

// 2. Fungsi Helper untuk Nama Posisi (SPOK)
function namaRole(index) {
    const roles = ["Subjek", "Predikat", "Objek", "Keterangan 1", "Keterangan 2"];
    return roles[index] || "Tidak diketahui";
}

// Fungsi Helper untuk Filter Kelas
function populateClassFilter(studentsData) {
    const select = document.getElementById('class-select');
    if (!select) return;

    // Ambil kelas unik dari profil siswa
    const classes = new Set();
    Object.values(studentsData).forEach(info => {
        const profile = info.profile || {};
        const className = (profile.class_name || profile.className || '').trim();
        if (className) {
            classes.add(className);
        }
    });

    // Urutkan kelas secara alfabetis
    const sortedClasses = Array.from(classes).sort();

    // Reset dropdown dengan opsi default
    select.innerHTML = '<option value="semua">Semua Kelas</option>';
    sortedClasses.forEach(cls => {
        const opt = document.createElement('option');
        opt.value = cls;
        opt.innerText = `Kelas ${cls}`;
        select.appendChild(opt);
    });

    // Pertahankan pilihan jika masih ada
    if (classes.has(currentSelectedClass)) {
        select.value = currentSelectedClass;
    } else {
        currentSelectedClass = 'semua';
        select.value = 'semua';
    }
}

function jalankanFilter() {
    if (currentSelectedClass === 'semua') {
        prosesDataDanRender(globalClassroomData);
        document.getElementById('class-summary-badge').innerText = `Total: ${Object.keys(globalClassroomData).length} Murid`;
        return;
    }

    const filteredData = {};
    Object.entries(globalClassroomData).forEach(([token, info]) => {
        const profile = info.profile || {};
        const className = (profile.class_name || profile.className || '').trim();
        if (className.toUpperCase() === currentSelectedClass.toUpperCase()) {
            filteredData[token] = info;
        }
    });

    prosesDataDanRender(filteredData);
    document.getElementById('class-summary-badge').innerText = `Total: ${Object.keys(filteredData).length} Murid`;
}

// Event listener untuk dropdown filter
document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('class-select');
    if (select) {
        select.addEventListener('change', (e) => {
            currentSelectedClass = e.target.value;
            jalankanFilter();
        });
    }
});

// 3. Tarik Data Sekali (One-Time Read) untuk Dashboard & Management
function fetchClassroomData() {
    fetch('/api/teacher/students')
        .then(response => {
            if (!response.ok) throw new Error('Gagal mengambil data siswa');
            return response.json();
        })
        .then(data => {
            globalClassroomData = data;
            
            document.getElementById('status').style.display = 'none';
            document.getElementById('filter-bar-container').style.display = 'block';
            document.getElementById('dashboard').style.display = 'grid';
            
            populateClassFilter(data);
            jalankanFilter();
        })
        .catch(error => {
            console.error("API Error:", error);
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
    let errorsPerBilik = { akademik: 0, profesional: 0, lainnya: 0 };

    let semuaSiswa = [];

    // Looping data JSON Firebase
    for (const [uid, studentInfo] of Object.entries(studentsData)) {
        const attempts = studentInfo.attempts;
        const attemptsArr = (attempts ? Object.values(attempts) : []).filter(a => a !== null && a !== undefined);

        if (attemptsArr.length > 0) {
            totalAttempts += attemptsArr.length;
            semuaSiswa.push({ uid, attempts: attemptsArr });

            // Evaluasi untuk Grafik Pie (Hanya Percobaan Pertama)
            const p1 = attemptsArr.find(a => a.attempt_number === 1);
            if (p1) {
                if (p1.is_correct) percobaanPertamaBenar++;
                else percobaanPertamaSalah++;
            }

            // Evaluasi untuk Grafik Bar (Posisi Mismatched) & Penghitungan per Bilik
            attemptsArr.forEach(attempt => {
                const bilik = attempt.bilik_id ? attempt.bilik_id.toLowerCase() : '';
                if (attempt.mismatched_positions && Array.isArray(attempt.mismatched_positions)) {
                    attempt.mismatched_positions.forEach(pos => {
                        if (pos >= 0 && pos < 5) {
                            errorPerPosisi[pos]++;
                            if (bilik === 'akademik') {
                                errorsPerBilik.akademik++;
                            } else if (bilik === 'profesional') {
                                errorsPerBilik.profesional++;
                            } else {
                                errorsPerBilik.lainnya++;
                            }
                        }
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

    // Render Class Summary & Recommendations
    renderClassSummary(totalAttempts, errorPerPosisi, errorsPerBilik);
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
                backgroundColor: '#4C5FD7',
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
                <button class="btn-action-card btn-info" title="Detail Percobaan" onclick="showAttemptsModal('${escapeHtml(token)}')">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <line x1="12" y1="16" x2="12" y2="12"></line>
                        <line x1="12" y1="8" x2="12.01" y2="8"></line>
                    </svg>
                    <span>Detail</span>
                </button>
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
    const studentInfo = globalClassroomData[token] || {};
    const profile = studentInfo.profile || {};
    
    editStudentTokenInput.value = token;
    editStudentNameInput.value = profile.name || profile.nickname || '';
    editStudentClassInput.value = profile.class_name || profile.className || '';
    editStudentPasswordInput.value = profile.password || '';
    editStudentNoteInput.value = profile.note || '';
    editStudentFormError.style.display = 'none';
    editStudentModal.style.display = 'flex';
}

function closeEditStudentModal() {
    editStudentModal.style.display = 'none';
}

// Attempts Modal Controls
const attemptsModal = document.getElementById('attempts-modal');
const attemptsModalStudentName = document.getElementById('attempts-modal-student-name');
const attemptsTableBody = document.getElementById('attempts-table-body');

function showAttemptsModal(token) {
    console.log('test');
    const studentInfo = globalClassroomData[token] || {};
    const profile = studentInfo.profile || {};
    const studentName = profile.name || profile.nickname || token;
    
    attemptsModalStudentName.innerText = studentName;
    attemptsTableBody.innerHTML = ''; // Clear

    const attempts = studentInfo.attempts;
    const attemptsArr = (attempts ? Object.values(attempts) : []).filter(a => a !== null && a !== undefined);

    // Calculate summary for modal
    let totalScore = 0;
    let totalWer = 0;
    let totalStars = 0;
    const attemptsCount = attemptsArr.length;
    let attemptsWithWerCount = 0;

    attemptsArr.forEach(a => {
        totalScore += a.score !== undefined ? a.score : (a.is_correct ? 100 : 0);
        if (a.wer !== undefined && a.wer !== null) {
            totalWer += a.wer;
            attemptsWithWerCount++;
        }
        totalStars += a.stars !== undefined ? a.stars : (a.is_correct ? 3 : 0);
    });

    const avgScore = attemptsCount > 0 ? Math.round(totalScore / attemptsCount) : '-';
    const avgWer = attemptsWithWerCount > 0 ? Math.round((totalWer / attemptsWithWerCount) * 100) + '%' : '-';
    const avgStars = attemptsCount > 0 ? (totalStars / attemptsCount).toFixed(1) : '-';

    // Color coding for score badges
    let scoreClass = 'amber';
    if (avgScore !== '-') {
        if (avgScore >= 80) scoreClass = 'green';
        else if (avgScore < 50) scoreClass = 'red';
    }
    let werClass = 'amber';
    if (avgWer !== '-') {
        const werNum = parseFloat(avgWer);
        if (werNum <= 20) werClass = 'green';
        else if (werNum > 50) werClass = 'red';
    }

    const summaryContainer = document.getElementById('attempts-modal-summary');
    if (summaryContainer) {
        summaryContainer.innerHTML = `
            <span class="metric-badge ${scoreClass}" style="font-size: 13px; padding: 6px 12px; font-weight: 600;">Rata-rata Nilai: ${avgScore}</span>
            <span class="metric-badge ${werClass}" style="font-size: 13px; padding: 6px 12px; font-weight: 600;">Rata-rata WER: ${avgWer}</span>
            <span class="metric-badge green" style="background-color: #fffbeb; color: #d97706; border: 1px solid #fde68a; font-size: 13px; padding: 6px 12px; font-weight: 600;">Rata-rata Bintang: ⭐ ${avgStars}</span>
        `;
    }

    if (attemptsArr.length === 0) {
        attemptsTableBody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--muted);">Belum ada data pengerjaan level.</td></tr>`;
    } else {
        // Sort attempts descending by timestamp
        attemptsArr.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

        attemptsArr.forEach((attempt) => {
            const tr = document.createElement('tr');
            
            // 1. Attempt Number
            const attemptNum = attempt.attempt_number || '-';
            
            // 2. Bilik / Level Info
            let levelInfo = '-';
            if (attempt.bilik_id && attempt.level_id) {
                const bilikStr = String(attempt.bilik_id);
                const bilikFormatted = bilikStr.charAt(0).toUpperCase() + bilikStr.slice(1);
                levelInfo = `Bilik ${bilikFormatted} / Lvl ${attempt.level_id}`;
            } else if (attempt.level_id) {
                levelInfo = `Lvl ${attempt.level_id}`;
            }

            // 3. Status/Hasil
            const statusBadge = attempt.is_correct
                ? `<span class="badge-correct">Benar</span>`
                : `<span class="badge-incorrect">Salah</span>`;
            
            // 3.5 Stars
            const starsCount = attempt.stars !== undefined ? attempt.stars : (attempt.is_correct ? 3 : 0);
            let starsHTML = '';
            for (let i = 0; i < 3; i++) {
                if (i < starsCount) {
                    starsHTML += '<span style="color: #f59e0b; font-size: 14px; margin-right: 1px;">★</span>';
                } else {
                    starsHTML += '<span style="color: #d1d5db; font-size: 14px; margin-right: 1px;">★</span>';
                }
            }

            // 4. Skor
            const score = attempt.score !== undefined ? Math.round(attempt.score) : (attempt.is_correct ? 100 : 0);
            
            // 5. WER
            const werVal = (attempt.wer !== undefined && attempt.wer !== null)
                ? `${Math.round(attempt.wer * 100)}%`
                : '-';
            
            // 6. Mismatched Positions
            let mismatchedStr = '-';
            if (attempt.mismatched_positions && Array.isArray(attempt.mismatched_positions) && attempt.mismatched_positions.length > 0) {
                const roles = ["S", "P", "O", "K1", "K2"];
                mismatchedStr = attempt.mismatched_positions
                    .map(pos => `<span class="badge-spok">${roles[pos] || pos}</span>`)
                    .join(' ');
            }

            // 7. Time
            let timeStr = '-';
            if (attempt.timestamp) {
                const d = new Date(attempt.timestamp);
                if (!isNaN(d.getTime())) {
                    timeStr = d.toLocaleString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit'
                    });
                }
            }

            tr.innerHTML = `
                <td>${attemptNum}</td>
                <td><strong>${levelInfo}</strong></td>
                <td>${statusBadge}</td>
                <td>${starsHTML}</td>
                <td><strong>${score}</strong></td>
                <td>${werVal}</td>
                <td>${mismatchedStr}</td>
                <td>${timeStr}</td>
            `;
            attemptsTableBody.appendChild(tr);
        });
    }

    attemptsModal.style.display = 'flex';
}

function closeAttemptsModal() {
    attemptsModal.style.display = 'none';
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

    fetch(`/api/teacher/students/${token}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, className, note, password })
    })
    .then(response => {
        if (!response.ok) throw new Error('Gagal menyimpan perubahan');
        return response.json();
    })
    .then(() => {
        closeEditStudentModal();
        fetchClassroomData();
    })
    .catch(err => {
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
        const response = await fetch('/api/teacher/students', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, className, note, password })
        });
        
        if (!response.ok) throw new Error('Gagal menambahkan siswa');
        const result = await response.json();

        closeStudentModal();
        showQrModal(result.token, result.password);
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
        fetch(`/api/teacher/students/${token}`, {
            method: 'DELETE'
        })
        .then(response => {
            if (!response.ok) throw new Error('Gagal menghapus siswa');
            return response.json();
        })
        .then(() => fetchClassroomData())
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

function showQrModal(token, explicitPassword) {
    modalTokenText.innerText = token;
    const studentInfo = globalClassroomData[token] || {};
    const password = explicitPassword || (studentInfo.profile && studentInfo.profile.password) || '';
    modalPasswordText.innerText = password ? `Password: ${password}` : 'Password belum tersedia';
    modal.style.display = 'flex';

    // Draw QR Code on Canvas using library
    const canvas = document.getElementById('qr-canvas');
    // Encode both token and password as JSON for the mobile scanner
    const qrPayload = JSON.stringify({ token: token, password: password });
    QRCode.toCanvas(canvas, qrPayload, {
        width: 180,
        margin: 1
    }, function (error) {
        if (error) console.error(error);
    });
}

document.getElementById('btn-close-modal').addEventListener('click', () => {
    modal.style.display = 'none';
});

window.onclick = function (event) {
    if (event.target == modal) modal.style.display = 'none';
    if (event.target == studentModal) closeStudentModal();
    if (event.target == editStudentModal) closeEditStudentModal();
    if (event.target == attemptsModal) closeAttemptsModal();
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
        
        // Cari unsur kalimat (SPOK) yang paling sering salah untuk siswa ini
        const counts = [0, 0, 0, 0, 0];
        attempts.forEach(a => {
            if (a.mismatched_positions && Array.isArray(a.mismatched_positions)) {
                a.mismatched_positions.forEach(pos => {
                    if (pos >= 0 && pos < 5) counts[pos]++;
                });
            }
        });
        
        let posisiSeringSalah = 0;
        let maxErrors = 0;
        for (let i = 0; i < 5; i++) {
            if (counts[i] > maxErrors) {
                maxErrors = counts[i];
                posisiSeringSalah = i;
            }
        }

        // Dimensi A: Kebutuhan Belajar (menggantikan Threshold)
        const ruleA = rekomendasiThreshold(attempts, posisiSeringSalah, 2);

        // Dimensi B: Perkembangan Belajar (menggantikan Tren)
        const ruleB = rekomendasiTren(attempts);

        // Dimensi C: Saran Pendampingan (menggantikan Kohort)
        const rataRataKelas = totalAttempts > 0 ? (errorPerPosisi.reduce((a, b) => a + b, 0) / totalAttempts) : 0;
        const errorSiswa = attempts.reduce((acc, curr) => acc + (curr.mismatched_positions ? curr.mismatched_positions.length : 0), 0);
        const errRateSiswa = errorSiswa / attempts.length;
        const ruleC = rekomendasiKohort(errRateSiswa, rataRataKelas);

        // SVG Icons untuk setiap baris
        const pinIcon = `
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#4C5FD7" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                <circle cx="12" cy="10" r="3"></circle>
            </svg>
        `;
        
        let trendIcon = '';
        if (ruleB.status === 'improve') {
            trendIcon = `
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18"></polyline>
                    <polyline points="17 6 23 6 23 12"></polyline>
                </svg>
            `;
        } else if (ruleB.status === 'decline') {
            trendIcon = `
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="23 18 13.5 8.5 8.5 13.5 1 6"></polyline>
                    <polyline points="17 18 23 18 23 12"></polyline>
                </svg>
            `;
        } else {
            trendIcon = `
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                    <polyline points="12 5 19 12 12 19"></polyline>
                </svg>
            `;
        }

        let cohortIcon = '';
        if (ruleC.status === 'individual') {
            cohortIcon = `
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6C4FD3" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                </svg>
            `;
        } else {
            cohortIcon = `
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6C4FD3" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                    <circle cx="9" cy="7" r="4"></circle>
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                    <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                </svg>
            `;
        }

        let insightHTML = `
            <div class="insight-student-name">Siswa ${escapeHtml(siswa.uid)}</div>
            <div class="insight-rows">
        `;

        if (ruleA) {
            insightHTML += `
                <div class="insight-row">
                    <span class="insight-row-icon">${pinIcon}</span>
                    <span class="insight-row-label">Kebutuhan Belajar:</span>
                    <span class="insight-row-value">${escapeHtml(ruleA)}</span>
                </div>
            `;
        }

        insightHTML += `
                <div class="insight-row">
                    <span class="insight-row-icon">${trendIcon}</span>
                    <span class="insight-row-label">Perkembangan Belajar:</span>
                    <span class="insight-row-value">${escapeHtml(ruleB.text)}</span>
                </div>
                <div class="insight-row">
                    <span class="insight-row-icon">${cohortIcon}</span>
                    <span class="insight-row-label">Saran Pendampingan:</span>
                    <span class="insight-row-value">${escapeHtml(ruleC.text)}</span>
                </div>
            </div>
        `;

        const div = document.createElement('div');
        div.className = 'insight-box';
        div.innerHTML = insightHTML;
        container.appendChild(div);
    });
}

function rekomendasiThreshold(attemptsSiswa, posisi, batas) {
    const errorCount = attemptsSiswa.filter(a => a.mismatched_positions && a.mismatched_positions.includes(posisi)).length;
    if (errorCount > batas) {
        switch(posisi) {
            case 0:
                return "Siswa membutuhkan bimbingan intensif dalam mengidentifikasi subjek kalimat.";
            case 1:
                return "Siswa membutuhkan pengayaan materi visual terkait posisi Predikat.";
            case 2:
                return "Siswa membutuhkan pendampingan khusus untuk mengenali Objek dalam kalimat.";
            case 3:
            case 4:
                return "Siswa kesulitan menempatkan Keterangan, berikan contoh variasi struktur kalimat.";
            default:
                return "Siswa membutuhkan bimbingan tambahan dalam menyusun struktur kalimat.";
        }
    }
    // Jika ada error tapi di bawah batas
    if (errorCount > 0) {
        return `Siswa perlu latihan berkala terutama pada bagian unsur ${namaRole(posisi)}.`;
    }
    return null;
}

function rekomendasiTren(attemptsSiswa) {
    if (attemptsSiswa.length < 2) {
        return {
            status: "stagnant",
            text: "Data belum cukup untuk melihat perkembangan (minimal 2 percobaan)."
        };
    }

    const separuh = Math.floor(attemptsSiswa.length / 2);
    const errRateAwal = errorRate(attemptsSiswa.slice(0, -separuh));
    const errRateAkhir = errorRate(attemptsSiswa.slice(-separuh));

    if (errRateAkhir < errRateAwal) {
        return {
            status: "improve",
            text: "Membaik, mulai menunjukkan pemahaman dasar."
        };
    }
    if (errRateAkhir > errRateAwal) {
        return {
            status: "decline",
            text: "Perlu perhatian, tren kesalahan memburuk."
        };
    }
    return {
        status: "stagnant",
        text: "Stagnan, belum ada perubahan pemahaman yang signifikan."
    };
}

function errorRate(attemptsArray) {
    if (attemptsArray.length === 0) return 0;
    const salah = attemptsArray.filter(a => !a.is_correct).length;
    return salah / attemptsArray.length;
}

function rekomendasiKohort(errRateSiswa, errRateRataRataKelas) {
    // Jika tingkat kesalahan siswa lebih tinggi dibanding rata-rata kelas
    if (errRateSiswa > errRateRataRataKelas * 1.2) {
        return {
            status: "individual",
            text: "Kesalahan individual, butuh pendekatan personal 1-on-1."
        };
    }
    return {
        status: "class",
        text: "Kesalahan ini umum di kelas, pertimbangkan pengajaran ulang klasikal."
    };
}

// ==========================================
// 7. RINGKASAN & REKOMENDASI KELAS (AGREGASI)
// ==========================================
function renderClassSummary(totalAttempts, errorPerPosisi, errorsPerBilik) {
    const card = document.getElementById('class-summary-card');
    const content = document.getElementById('class-summary-content');
    const label = document.getElementById('class-summary-label');
    if (!card || !content) return;

    // Set class label text based on filter
    if (currentSelectedClass === 'semua') {
        label.innerText = 'Semua Kelas';
    } else {
        label.innerText = `Kelas ${currentSelectedClass}`;
    }

    if (totalAttempts === 0) {
        content.innerHTML = `
            <div style="grid-column: span 2; text-align: center; color: var(--muted); padding: 20px; font-size: 13px;">
                Belum ada data evaluasi pembelajaran untuk kelas ini.
            </div>
        `;
        card.style.display = 'block';
        return;
    }

    // 1. Cari unsur paling sering salah & paling dikuasai
    let maxIdx = 0;
    let minIdx = 0;
    let maxVal = errorPerPosisi[0];
    let minVal = errorPerPosisi[0];

    for (let i = 1; i < 5; i++) {
        if (errorPerPosisi[i] > maxVal) {
            maxVal = errorPerPosisi[i];
            maxIdx = i;
        }
        if (errorPerPosisi[i] < minVal) {
            minVal = errorPerPosisi[i];
            minIdx = i;
        }
    }

    const mostErrorRole = namaRole(maxIdx);
    const mostMasteredRole = namaRole(minIdx);

    // Calculate total errors
    const totalErrors = errorPerPosisi.reduce((a, b) => a + b, 0);
    const avgErrorsPerAttempt = totalErrors / totalAttempts;

    // Grammatical case detailed descriptions
    const caseDescriptions = {
        0: "Murid sering kesulitan mengidentifikasi <strong>pelaku utama (Subjek)</strong> yang melakukan tindakan dalam struktur kalimat formal.",
        1: "Murid sering kesulitan mengidentifikasi <strong>kata kerja utama atau tindakan (Predikat)</strong> yang sedang berlangsung dalam kalimat.",
        2: "Murid sering kesulitan menentukan <strong>penerima aksi (Objek)</strong> yang menjadi sasaran langsung dari tindakan subjek.",
        3: "Murid sering keliru menempatkan atau membedakan <strong>Keterangan pertama</strong> (seperti keterangan waktu atau tempat).",
        4: "Murid sering keliru menempatkan atau membedakan <strong>Keterangan kedua</strong> (keterangan tambahan/pelengkap)."
    };

    // Determine the most challenging Bilik topic
    let bilikInfoText = "";
    if (totalErrors > 0 && errorsPerBilik) {
        if (errorsPerBilik.akademik > errorsPerBilik.profesional && errorsPerBilik.akademik > 0) {
            bilikInfoText = ` Kasus kesalahan paling menonjol ditemukan pada topik <strong>Bilik Sekolah (Akademik)</strong> dengan total ${errorsPerBilik.akademik} kesalahan.`;
        } else if (errorsPerBilik.profesional > errorsPerBilik.akademik && errorsPerBilik.profesional > 0) {
            bilikInfoText = ` Kasus kesalahan paling menonjol ditemukan pada topik <strong>Bilik Profesional (Persiapan Karir)</strong> dengan total ${errorsPerBilik.profesional} kesalahan.`;
        } else if (errorsPerBilik.akademik > 0 || errorsPerBilik.profesional > 0) {
            bilikInfoText = ` Kasus kesalahan tersebar merata di antara topik Bilik Sekolah dan Bilik Profesional.`;
        }
    }

    // 2. Generate class-wide recommendation text
    let recommendationTitle = 'Rekomendasi Strategi Kelas';
    let recommendationText = '';
    let recIcon = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="16" x2="12" y2="12"></line>
            <line x1="12" y1="8" x2="12.01" y2="8"></line>
        </svg>
    `;

    if (maxVal === 0) {
        recommendationText = "Luar biasa! Tidak ada kesalahan yang tercatat di kelas ini. Pemahaman seluruh murid terhadap struktur kalimat SPOK telah sempurna.";
    } else {
        const grammaticalCaseDesc = caseDescriptions[maxIdx] || "";
        
        if (avgErrorsPerAttempt > 1.5) {
            recommendationText = `Tingkat kesalahan rata-rata kelas cukup tinggi pada bagian <strong>${mostErrorRole}</strong> (${maxVal}x). ${grammaticalCaseDesc}${bilikInfoText} Disarankan mengadakan <strong>penjelasan ulang klasikal (sekelas)</strong> untuk memantapkan konsep unsur ini sebelum beralih ke materi selanjutnya.`;
        } else if (maxVal > totalErrors * 0.5) {
            recommendationText = `Kesalahan kelas ini sangat terpusat pada bagian <strong>${mostErrorRole}</strong> (${maxVal}x). ${grammaticalCaseDesc}${bilikInfoText} Direkomendasikan memberikan <strong>latihan fokus mandiri</strong> khusus bertema ${mostErrorRole}.`;
        } else if (avgErrorsPerAttempt <= 0.4) {
            recommendationText = `Secara umum pemahaman struktur kalimat kelas sudah sangat baik (kesalahan rata-rata di bawah 0.4 per pengerjaan).${bilikInfoText} Murid dapat diarahkan untuk **latihan mandiri** pada Bilik Profesional atau level yang lebih tinggi.`;
        } else {
            recommendationText = `Tingkat kesalahan kelas tergolong sedang, dengan kendala utama pada penentuan <strong>${mostErrorRole}</strong> (${maxVal}x). ${grammaticalCaseDesc}${bilikInfoText} Berikan tugas **diskusi kelompok kecil (peer learning)** agar murid saling mengoreksi posisi unsur ini.`;
        }
    }

    content.innerHTML = `
        <div class="summary-metric-card">
            <div class="summary-metric-title">Metrik Evaluasi Kalimat</div>
            <div class="summary-metric-row">
                <span class="summary-metric-label">Unsur Paling Banyak Salah:</span>
                <span class="summary-metric-value danger">${escapeHtml(mostErrorRole)} (${maxVal}x)</span>
            </div>
            <div class="summary-metric-row">
                <span class="summary-metric-label">Unsur Paling Dikuasai:</span>
                <span class="summary-metric-value success">${escapeHtml(mostMasteredRole)} (${minVal}x)</span>
            </div>
            <div class="summary-metric-row">
                <span class="summary-metric-label">Rata-rata Kesalahan / Percobaan:</span>
                <span class="summary-metric-value" style="background-color: #f1f5f9; color: #475569; font-weight:700;">${avgErrorsPerAttempt.toFixed(2)}</span>
            </div>
        </div>
        <div class="class-recommendation-box">
            <div class="class-recommendation-title">
                ${recIcon}
                <span>${escapeHtml(recommendationTitle)}</span>
            </div>
            <div class="class-recommendation-text">
                ${recommendationText}
            </div>
        </div>
    `;

    card.style.display = 'block';
}



