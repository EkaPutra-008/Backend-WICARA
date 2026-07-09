const express = require('express');
const path = require('path');
const cors = require('cors');
const dotenv = require('dotenv');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { initializeApp } = require('firebase/app');
const { getDatabase, ref, get, set, update, push } = require('firebase/database');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// Load environment variables
dotenv.config();

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

// Firebase Configuration (Matching client-side configuration)
const firebaseConfig = {
  apiKey: process.env.FIREBASE_API_KEY,
  authDomain: process.env.FIREBASE_AUTH_DOMAIN,
  databaseURL: process.env.FIREBASE_DATABASE_URL,
  projectId: process.env.FIREBASE_PROJECT_ID,
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.FIREBASE_APP_ID,
  measurementId: process.env.FIREBASE_MEASUREMENT_ID
};

// Initialize Firebase
const firebaseApp = initializeApp(firebaseConfig);
const db = getDatabase(firebaseApp);

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "dummy-key");

const JWT_SECRET = process.env.JWT_SECRET || 'wicara-super-secret-key-2026';

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(
    header
      .split(';')
      .map(part => part.trim())
      .filter(Boolean)
      .map(part => {
        const index = part.indexOf('=');
        if (index === -1) return [part, ''];
        return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
      })
  );
}

function getTeacherSession(req) {
  const token = parseCookies(req).teacher_session;
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return decoded.role === 'teacher' ? decoded : null;
  } catch {
    return null;
  }
}

function requireTeacherPage(req, res, next) {
  if (getTeacherSession(req)) return next();
  return res.redirect('/teacher-login.html');
}

function requireTeacherApi(req, res, next) {
  if (getTeacherSession(req)) return next();
  return res.status(401).json({ detail: 'Sesi guru diperlukan' });
}

function setTeacherCookie(res, username) {
  const token = jwt.sign({ sub: username, role: 'teacher' }, JWT_SECRET, { expiresIn: '8h' });
  res.setHeader('Set-Cookie', `teacher_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${8 * 60 * 60}`);
}

function clearTeacherCookie(res) {
  res.setHeader('Set-Cookie', 'teacher_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
}

// ---------------- TEACHER DASHBOARD AUTH ----------------
app.get('/', (req, res) => {
  res.redirect(getTeacherSession(req) ? '/index.html' : '/teacher-login.html');
});

app.get('/teacher-login.html', (req, res) => {
  if (getTeacherSession(req)) return res.redirect('/index.html');
  return res.sendFile(path.join(__dirname, 'static', 'teacher-login.html'));
});

app.get('/index.html', requireTeacherPage, (req, res) => {
  return res.sendFile(path.join(__dirname, 'static', 'index.html'));
});

app.get('/app.js', requireTeacherPage, (req, res) => {
  return res.sendFile(path.join(__dirname, 'static', 'app.js'));
});

app.get('/logo.png', (req, res) => {
  return res.sendFile(path.join(__dirname, 'static', 'logo.png'));
});

app.get('/api/auth/teacher-session', requireTeacherApi, (req, res) => {
  return res.json({ status: 'ok' });
});

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

app.post('/api/auth/teacher-login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ detail: 'Username dan password wajib diisi' });
    }

    const cleanUsername = username.trim().toLowerCase();

    // Check Firebase
    const teacherRef = ref(db, `teachers/${cleanUsername}`);
    const snapshot = await get(teacherRef);

    if (snapshot.exists()) {
      const teacherData = snapshot.val();
      const hashedPassword = hashPassword(password);
      if (teacherData.password === hashedPassword) {
        setTeacherCookie(res, username);
        return res.json({ status: 'ok' });
      }
    }

    return res.status(401).json({ detail: 'Username atau password guru tidak sesuai' });
  } catch (error) {
    console.error('Teacher login error:', error);
    return res.status(500).json({ detail: error.message });
  }
});

app.post('/api/auth/teacher-register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ detail: 'Username dan password wajib diisi' });
    }

    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername.length < 3) {
      return res.status(400).json({ detail: 'Username minimal 3 karakter' });
    }
    if (password.length < 6) {
      return res.status(400).json({ detail: 'Password minimal 6 karakter' });
    }

    const teacherRef = ref(db, `teachers/${cleanUsername}`);
    const snapshot = await get(teacherRef);
    if (snapshot.exists()) {
      return res.status(400).json({ detail: 'Username sudah digunakan' });
    }

    const hashedPassword = hashPassword(password);
    await set(teacherRef, {
      password: hashedPassword,
      created_at: Date.now()
    });

    // Auto-login after registration
    setTeacherCookie(res, cleanUsername);
    return res.status(200).json({ status: 'ok' });

  } catch (error) {
    console.error('Teacher register error:', error);
    return res.status(500).json({ detail: error.message });
  }
});

app.post('/api/auth/teacher-logout', (req, res) => {
  clearTeacherCookie(res);
  return res.json({ status: 'ok' });
});
// Middleware to verify Student JWT Token
function authenticateStudent(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ detail: 'Token otorisasi diperlukan' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.studentId = decoded.sub;
    next();
  } catch (err) {
    return res.status(401).json({ detail: 'Sesi kedaluwarsa atau tidak valid' });
  }
}

// ---------------- AUTHENTICATION ENDPOINTS ----------------

// Student login via token
app.post('/api/auth/student-login', async (req, res) => {
  try {
    const { token, password } = req.body;
    if (!token) {
      return res.status(400).json({ detail: 'Token wajib diisi' });
    }
    const cleanToken = token.trim().toUpperCase();

    // In Firebase RTDB, we look up /students/{cleanToken}
    const studentRef = ref(db, `students/${cleanToken}`);
    const snapshot = await get(studentRef);

    if (!snapshot.exists()) {
      return res.status(401).json({ detail: 'Token tidak ditemukan. Silakan hubungi gurumu atau daftar baru.' });
    }

    const studentData = snapshot.val();
    const expectedPassword = studentData.profile?.password;
    if (expectedPassword && password !== expectedPassword) {
      return res.status(401).json({ detail: 'Password siswa tidak sesuai. Silakan cek kembali.' });
    }

    // Update last login
    await update(studentRef, {
      "profile/last_login_at": new Date().toISOString()
    });

    // Create JWT
    const accessToken = jwt.sign({ sub: cleanToken, role: 'student' }, JWT_SECRET, { expiresIn: '90d' });

    // Return profile badge
    const rawAvatar = studentData.profile?.avatar || {};
    const avatar = {
      label: rawAvatar.label || cleanToken.replace('WCR-', 'S'),
      color: rawAvatar.color || "#3B82F6",
      emoji: rawAvatar.emoji || "🐱"
    };

    return res.status(200).json({
      access_token: accessToken,
      avatar: avatar
    });

  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ detail: error.message });
  }
});

// Student register
app.post('/api/auth/student-register', async (req, res) => {
  try {
    const { nickname, password, avatar } = req.body;
    if (!nickname || !password) {
      return res.status(400).json({ detail: 'Nama panggilan dan password wajib diisi' });
    }
    const cleanNickname = nickname.trim();
    if (cleanNickname.length < 2) {
      return res.status(400).json({ detail: 'Nama panggilan minimal 2 karakter' });
    }

    // Generate unique token WCR-XX
    let token = "";
    let isUnique = false;

    const studentsRef = ref(db, 'students');
    const snapshot = await get(studentsRef);
    const students = snapshot.val() || {};

    while (!isUnique) {
      token = "WCR-" + Math.floor(10 + Math.random() * 90);
      if (!students[token]) {
        isUnique = true;
      }
    }

    const emoji = avatar?.emoji || "🦁";
    const color = avatar?.color || "#3B82F6";

    // Set student data
    const studentRef = ref(db, `students/${token}`);
    await set(studentRef, {
      profile: {
        nickname: cleanNickname,
        password: password,
        created_at: Date.now(),
        avatar: {
          emoji: emoji,
          color: color,
          label: cleanNickname.substring(0, 2).toUpperCase()
        }
      },
      attempts: {},
      progress: {}
    });

    // Create JWT
    const accessToken = jwt.sign({ sub: token, role: 'student' }, JWT_SECRET, { expiresIn: '90d' });

    return res.status(200).json({
      access_token: accessToken,
      token: token,
      avatar: {
        label: cleanNickname.substring(0, 2).toUpperCase(),
        color: color,
        emoji: emoji
      }
    });

  } catch (error) {
    console.error('Student register error:', error);
    return res.status(500).json({ detail: error.message });
  }
});

// Student update profile
app.put('/api/profile', authenticateStudent, async (req, res) => {
  try {
    const { nickname, password, avatar } = req.body;
    if (!nickname || !password) {
      return res.status(400).json({ detail: 'Nama panggilan dan password wajib diisi' });
    }
    const cleanNickname = nickname.trim();
    if (cleanNickname.length < 2) {
      return res.status(400).json({ detail: 'Nama panggilan minimal 2 karakter' });
    }

    const emoji = avatar?.emoji || "🦁";
    const color = avatar?.color || "#3B82F6";

    const profileRef = ref(db, `students/${req.studentId}/profile`);
    await update(profileRef, {
      nickname: cleanNickname,
      password: password,
      avatar: {
        emoji: emoji,
        color: color,
        label: cleanNickname.substring(0, 2).toUpperCase()
      }
    });

    return res.status(200).json({ status: 'ok' });
  } catch (error) {
    console.error('Update profile error:', error);
    return res.status(500).json({ detail: error.message });
  }
});

// ---------------- PROGRESS ENDPOINTS ----------------

// Get Student Progress
app.get('/api/progress', authenticateStudent, async (req, res) => {
  try {
    const progressRef = ref(db, `students/${req.studentId}/progress`);
    const snapshot = await get(progressRef);

    const progressData = snapshot.val() || {};

    // Convert key-value format { "akademik_1": { "status": "completed" } } to flat array
    // match the format: { progress: [ { bilik_id: 'akademik', level_id: 1, status: 'completed' } ] }
    const progressList = [];
    Object.entries(progressData).forEach(([key, val]) => {
      // key is like "akademik_1" or "mobilitas_2"
      const parts = key.split('_');
      if (parts.length >= 2) {
        const bilikId = parts[0];
        const levelId = parseInt(parts[1], 10);
        progressList.push({
          bilik_id: bilikId,
          level_id: levelId,
          status: val.status || 'unlocked',
          completed_at: val.completed_at || null
        });
      }
    });

    return res.status(200).json({ progress: progressList });

  } catch (error) {
    console.error('Fetch progress error:', error);
    return res.status(500).json({ detail: error.message });
  }
});

// Update Student Progress
app.post('/api/progress', authenticateStudent, async (req, res) => {
  try {
    const { bilikId, levelId, status } = req.body;
    if (!bilikId || !levelId || !status) {
      return res.status(400).json({ detail: 'bilikId, levelId, dan status wajib diisi' });
    }

    const progressItemKey = `${bilikId}_${levelId}`;
    const progressRef = ref(db, `students/${req.studentId}/progress/${progressItemKey}`);

    const updateData = {
      status,
      completed_at: status === 'completed' ? new Date().toISOString() : null
    };

    await set(progressRef, updateData);

    return res.status(200).json({ status: 'ok' });

  } catch (error) {
    console.error('Update progress error:', error);
    return res.status(500).json({ detail: error.message });
  }
});

// ---------------- ATTEMPT LOGGING ENDPOINTS ----------------

// Log Student Level Attempt
app.post('/api/log', authenticateStudent, async (req, res) => {
  try {
    const { is_correct, mismatched_positions, bilik_id, level_id, score, wer, stars } = req.body;

    // Get attempts list for this student to determine the attempt number
    const attemptsRef = ref(db, `students/${req.studentId}/attempts`);
    const snapshot = await get(attemptsRef);

    let attemptsCount = 0;
    if (snapshot.exists()) {
      attemptsCount = Object.keys(snapshot.val()).length;
    }

    const attemptNumber = attemptsCount + 1;

    const newAttemptRef = push(attemptsRef);
    const newAttempt = {
      attempt_number: attemptNumber,
      is_correct: !!is_correct,
      mismatched_positions: Array.isArray(mismatched_positions) ? mismatched_positions : [],
      timestamp: new Date().getTime(),
      bilik_id: bilik_id || "",
      level_id: level_id ? parseInt(level_id, 10) : 0,
      score: typeof score === 'number' ? score : (is_correct ? 100 : 0),
      wer: typeof wer === 'number' ? wer : null,
      stars: typeof stars === 'number' ? stars : (is_correct ? 3 : 0)
    };

    await set(newAttemptRef, newAttempt);

    return res.status(200).json({ status: 'logged', attempt_number: attemptNumber });

  } catch (error) {
    console.error('Attempt logging error:', error);
    return res.status(500).json({ detail: error.message });
  }
});

// ---------------- AI HELPER ENDPOINTS ----------------

// Helper function to query Gemini
async function queryGemini(systemPrompt, userPrompt) {
  try {
    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      systemInstruction: systemPrompt,
      generationConfig: {
        maxOutputTokens: 1024,
        temperature: 0.7,
        responseMimeType: "application/json",
      },
    });

    const result = await model.generateContent({
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
    });

    const text = result.response.text();
    return JSON.parse(text);
  } catch (err) {
    console.error("Gemini API call failed:", err);
    throw err;
  }
}

// 1. Emergency Assist
app.post('/api/ai/emergency-assist', async (req, res) => {
  try {
    const { user_input, scenario } = req.body;
    if (!user_input || !scenario) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const systemPrompt = `Kamu adalah asisten komunikasi darurat untuk siswa tunarungu. Tugasmu mengubah input informal menjadi kalimat formal yang sangat sopan dan mudah dipahami.

ATURAN PENTING:
- Buat kalimat FORMAL yang SANGAT SOPAN
- Kalimat harus jelas dan mudah dibaca (font besar jika ditampilkan)
- Analisis SPOK (Subjek-Predikat-Objek-Keterangan)
- Jawab HANYA dalam format JSON

FORMAT JSON:
{
  "formal_text": "Kalimat formal lengkap",
  "spok": { "S": "Subjek", "P": "Predikat", "O": "Objek", "K": "Keterangan" },
  "context": "Penjelasan singkat konteks penggunaan"
}`;

    const userPrompt = `Situasi darurat: ${scenario}. Input pengguna: "${user_input}". Ubah menjadi kalimat formal darurat.`;

    try {
      const data = await queryGemini(systemPrompt, userPrompt);
      return res.json(data);
    } catch {
      // Fallback
      return res.json({
        formal_text: `Mohon bantuan, ${user_input}. Terima kasih atas pengertiannya.`,
        spok: { S: "Saya", P: "memohon bantuan", O: user_input, K: "" },
        context: "Kalimat darurat dasar"
      });
    }
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

// 2. Vocabulary Helper
app.post('/api/ai/vocabulary-helper', async (req, res) => {
  try {
    const { informal_word, context } = req.body;
    if (!informal_word) {
      return res.status(400).json({ error: "Missing informal_word" });
    }

    const systemPrompt = `Kamu adalah kamus padanan kata formal bahasa Indonesia untuk siswa tunarungu.
Tugasmu adalah mencarikan beberapa kata/frasa formal yang sepadan dengan kata informal yang diberikan pengguna.
Tuliskan pula satu contoh kalimat yang lengkap dan sangat sopan yang bisa langsung disalin siswa.
Jawab HANYA dalam format JSON.

FORMAT JSON:
{
  "informal": "kata informal input",
  "formal_alternatives": ["alternatif formal 1", "alternatif formal 2"],
  "example_sentence": "Contoh kalimat formal lengkap menggunakan salah satu alternatif",
  "formality_level": 4
}`;

    const userPrompt = `Kata informal: "${informal_word}", Konteks komunikasi: "${context || 'umum'}". Cari padanan formalnya.`;

    try {
      const data = await queryGemini(systemPrompt, userPrompt);
      return res.json(data);
    } catch {
      // Fallback
      return res.json({
        informal: informal_word,
        formal_alternatives: [informal_word],
        example_sentence: `Saya mohon maaf karena ${informal_word}.`,
        formality_level: 3
      });
    }
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

// 3. Sentence Feedback
app.post('/api/ai/sentence-feedback', async (req, res) => {
  try {
    const { user_sentence, context } = req.body;
    if (!user_sentence) {
      res.status(400).json({ error: "Missing user_sentence" });
    }

    const systemPrompt = `Kamu adalah tutor bahasa Indonesia formal untuk siswa tunarungu.
Periksa kalimat buatan siswa, berikan nilai formalitas, tunjukkan kelebihan, berikan saran perbaikan dengan cara yang suportif (hindari kata menyalahkan), dan berikan contoh kalimat yang lebih baik.
Jawab HANYA dalam format JSON.

FORMAT JSON:
{
  "formality_score": 3,
  "formality_max": 5,
  "strengths": ["kelebihan 1", "kelebihan 2"],
  "suggestions": ["saran 1", "saran 2"],
  "improved_sentence": "Kalimat formal yang disarankan",
  "spok_analysis": {
    "S": "Subjek",
    "P": "Predikat",
    "O": "Objek/Pelengkap",
    "K": "Keterangan"
  }
}`;

    const userPrompt = `Kalimat siswa: "${user_sentence}", Konteks: "${context || 'umum'}". Analisis dan berikan feedback.`;

    try {
      const data = await queryGemini(systemPrompt, userPrompt);
      return res.json(data);
    } catch {
      return res.json({
        formality_score: 3,
        formality_max: 5,
        strengths: ["Kalimat sudah memiliki informasi yang jelas."],
        suggestions: ["Bisa dirapikan tata bahasanya agar terdengar lebih formal."],
        improved_sentence: user_sentence,
        spok_analysis: { S: "Saya", P: "menyampaikan", O: "pesan", K: "" }
      });
    }
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

// ---------------- TEACHER CRUD API FOR STUDENTS ----------------
app.get('/api/teacher/students', requireTeacherApi, async (req, res) => {
  try {
    const studentsRef = ref(db, 'students');
    const snapshot = await get(studentsRef);
    const data = snapshot.val() || {};
    return res.json(data);
  } catch (error) {
    console.error('Error fetching students:', error);
    return res.status(500).json({ error: 'Gagal mengambil data siswa' });
  }
});

app.post('/api/teacher/students', requireTeacherApi, async (req, res) => {
  try {
    const { name, className, note, password } = req.body;
    if (!name || !className || !password) {
      return res.status(400).json({ error: 'Nama, kelas, dan password wajib diisi' });
    }

    const studentsRef = ref(db, 'students');
    const snapshot = await get(studentsRef);
    const students = snapshot.val() || {};

    let token = "";
    let isUnique = false;
    while (!isUnique) {
      token = "WCR-" + Math.floor(10 + Math.random() * 90);
      if (!students[token]) {
        isUnique = true;
      }
    }

    const avatarColors = ['#2563EB', '#0F766E', '#7C3AED', '#B45309', '#BE123C', '#4338CA', '#047857'];
    const suffix = token.replace('WCR-', '').slice(-2);
    const label = suffix ? `S${suffix}` : 'S';
    
    const avatar = {
      label: label,
      color: avatarColors[Math.floor(Math.random() * avatarColors.length)]
    };

    const newStudent = {
      profile: {
        name,
        class_name: className,
        note: note || "",
        password,
        created_at: Date.now(),
        avatar
      },
      attempts: {},
      progress: {}
    };

    await set(ref(db, `students/${token}`), newStudent);
    return res.json({ success: true, token, password });
  } catch (error) {
    console.error('Error adding student:', error);
    return res.status(500).json({ error: 'Gagal menambahkan siswa' });
  }
});

app.put('/api/teacher/students/:token', requireTeacherApi, async (req, res) => {
  try {
    const { token } = req.params;
    const { name, className, note, password } = req.body;
    if (!name || !className || !password) {
      return res.status(400).json({ error: 'Nama, kelas, dan password wajib diisi' });
    }

    const profileRef = ref(db, `students/${token}/profile`);
    await update(profileRef, {
      name,
      class_name: className,
      note: note || "",
      password,
      nickname: name
    });
    return res.json({ success: true });
  } catch (error) {
    console.error('Error updating student:', error);
    return res.status(500).json({ error: 'Gagal mengubah data siswa' });
  }
});

app.delete('/api/teacher/students/:token', requireTeacherApi, async (req, res) => {
  try {
    const { token } = req.params;
    await set(ref(db, `students/${token}`), null);
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting student:', error);
    return res.status(500).json({ error: 'Gagal menghapus siswa' });
  }
});

// ---------------- SERVER LISTEN ----------------
const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
  console.log(`WICARA Backend listening on port ${PORT}`);
  console.log(`Teacher dashboard live at http://localhost:${PORT}/index.html`);
});







