const { initializeApp } = require('firebase/app');
const { getDatabase, ref, set } = require('firebase/database');
const crypto = require('crypto');
const dotenv = require('dotenv');

// Load environment variables
dotenv.config();

// Firebase Configuration
const firebaseConfig = {
  apiKey: process.env.FIREBASE_API_KEY || "AIzaSyCXWGvpoFdIYK1TFWXyMf9UJDpAgPLHmLg",
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || "wicara-mvp.firebaseapp.com",
  databaseURL: process.env.FIREBASE_DATABASE_URL || "https://wicara-mvp-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: process.env.FIREBASE_PROJECT_ID || "wicara-mvp",
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "wicara-mvp.firebasestorage.app",
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "586201738273",
  appId: process.env.FIREBASE_APP_ID || "1:586201738273:web:f03bdbea9c03be57230760",
  measurementId: process.env.FIREBASE_MEASUREMENT_ID || "G-26C6GV70RK"
};

// Initialize Firebase
const firebaseApp = initializeApp(firebaseConfig);
const db = getDatabase(firebaseApp);

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

async function runSeeder() {
  console.log("Memulai seeding database Firebase WICARA...");

  try {
    // 1. Seed Teacher Account
    const teacherUsername = "guru";
    const teacherPasswordRaw = "wicara2026";
    const teacherPasswordHashed = hashPassword(teacherPasswordRaw);

    console.log(`Writing teacher account: ${teacherUsername} / ${teacherPasswordRaw}`);
    await set(ref(db, `teachers/${teacherUsername}`), {
      password: teacherPasswordHashed,
      created_at: Date.now()
    });

    // 2. Seed Default Student Accounts
    console.log("Writing student accounts...");
    const seedStudents = {
      "WCR-01": {
        profile: {
          name: "Budi Pratama",
          nickname: "Budi",
          class_name: "7A",
          password: "budi",
          created_at: Date.now() - 86400000 * 2, // 2 days ago
          avatar: {
            emoji: "🦁",
            color: "#F59E0B",
            label: "BU"
          }
        },
        progress: {
          "akademik_1": {
            status: "completed",
            updated_at: new Date(Date.now() - 3600000 * 5).toISOString() // 5 hours ago
          },
          "akademik_2": {
            status: "completed",
            updated_at: new Date(Date.now() - 3600000 * 4).toISOString() // 4 hours ago
          }
        },
        attempts: {
          "attempt_1": {
            attempt_number: 1,
            is_correct: false,
            mismatched_positions: [1], // Predicate error
            timestamp: new Date(Date.now() - 3600000 * 6).toISOString()
          },
          "attempt_2": {
            attempt_number: 2,
            is_correct: true,
            mismatched_positions: [],
            timestamp: new Date(Date.now() - 3600000 * 5).toISOString()
          }
        }
      },
      "WCR-02": {
        profile: {
          name: "Dinda Lestari",
          nickname: "Dinda",
          class_name: "7B",
          password: "dinda",
          created_at: Date.now() - 86400000 * 3, // 3 days ago
          avatar: {
            emoji: "🦊",
            color: "#EF4444",
            label: "DI"
          }
        },
        progress: {
          "sosial_1": {
            status: "completed",
            updated_at: new Date(Date.now() - 3600000 * 10).toISOString() // 10 hours ago
          }
        },
        attempts: {
          "attempt_1": {
            attempt_number: 1,
            is_correct: false,
            mismatched_positions: [3], // Keterangan error
            timestamp: new Date(Date.now() - 3600000 * 11).toISOString()
          },
          "attempt_2": {
            attempt_number: 2,
            is_correct: true,
            mismatched_positions: [],
            timestamp: new Date(Date.now() - 3600000 * 10).toISOString()
          }
        }
      },
      "WCR-03": {
        profile: {
          name: "Rian Setiawan",
          nickname: "Rian",
          class_name: "7A",
          password: "rian",
          created_at: Date.now() - 86400000 * 1, // 1 day ago
          avatar: {
            emoji: "🤖",
            color: "#3B82F6",
            label: "RI"
          }
        },
        progress: {},
        attempts: {}
      }
    };

    for (const [token, data] of Object.entries(seedStudents)) {
      console.log(`Writing student account: ${token} (Nickname: ${data.profile.nickname}, Password: ${data.profile.password})`);
      await set(ref(db, `students/${token}`), data);
    }

    console.log("Seeding database WICARA sukses selesai!");
    process.exit(0);
  } catch (error) {
    console.error("Gagal melakukan seeding database:", error);
    process.exit(1);
  }
}

runSeeder();
