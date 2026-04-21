import fs from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const DB_FILE = join(__dirname, 'database.json')

// Ma'lumotlar bazasini yuklash
function loadDB() {
	try {
		if (fs.existsSync(DB_FILE)) {
			const data = fs.readFileSync(DB_FILE, 'utf8')
			return JSON.parse(data)
		}
	} catch (e) {
		console.error('DB yuklash xatosi:', e.message)
	}
	return { users: {}, sessions: {} }
}

// Ma'lumotlar bazasini saqlash
function saveDB(db) {
	try {
		fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2))
	} catch (e) {
		console.error('DB saqlash xatosi:', e.message)
	}
}

let dbData = loadDB()

export const db = {
	// Foydalanuvchini olish yoki yaratish
	getUser: userId => {
		if (!dbData.users[userId]) {
			dbData.users[userId] = {
				userId: userId,
				username: null,
				firstSeen: Date.now(),
				questionStats: {},
				groupStats: {},
				sessions: [],
				totalCorrect: 0,
				totalAttempts: 0,
			}
			saveDB(dbData)
		}
		return dbData.users[userId]
	},

	// Foydalanuvchi ma'lumotlarini yangilash
	updateUser: (userId, data) => {
		if (!dbData.users[userId]) {
			db.getUser(userId)
		}
		dbData.users[userId] = { ...dbData.users[userId], ...data }
		saveDB(dbData)
	},

	// Savol javobini qayd etish
	recordAnswer: (userId, questionId, isCorrect, group) => {
		const user = db.getUser(userId)

		if (!user.questionStats[questionId]) {
			user.questionStats[questionId] = {
				correct: 0,
				wrong: 0,
				lastAttempt: Date.now(),
			}
		}

		if (isCorrect) {
			user.questionStats[questionId].correct++
			user.totalCorrect++
		} else {
			user.questionStats[questionId].wrong++
		}
		user.questionStats[questionId].lastAttempt = Date.now()
		user.totalAttempts++

		if (group) {
			if (!user.groupStats[group]) {
				user.groupStats[group] = { correct: 0, total: 0 }
			}
			user.groupStats[group].total++
			if (isCorrect) user.groupStats[group].correct++
		}

		saveDB(dbData)
	},

	// Guruhdagi progress — TUZATILDI: total har doim 20 ta
	getGroupProgress: (userId, group) => {
		const user = db.getUser(userId)
		const groupStart = (group - 1) * 20
		const groupEnd = group * 20

		let correct = 0
		const groupQuestions = []

		for (let i = groupStart + 1; i <= Math.min(groupEnd, 150); i++) {
			const stats = user.questionStats[i]
			const isCorrect = stats && stats.correct > 0
			if (isCorrect) correct++

			groupQuestions.push({
				id: i,
				hasAttempt: !!stats,
				correct: stats?.correct || 0,
				wrong: stats?.wrong || 0,
				lastAttempt: stats?.lastAttempt || null,
			})
		}

		const total = groupQuestions.length

		return {
			group,
			start: groupStart + 1,
			end: Math.min(groupEnd, 150),
			correct,
			total,
			progress: total > 0 ? Math.round((correct / total) * 100) : 0,
			questions: groupQuestions,
		}
	},

	// Guruhdagi o'tilmagan savollarni olish
	getUnansweredQuestions: (userId, group) => {
		const user = db.getUser(userId)
		const groupStart = (group - 1) * 20
		const groupEnd = group * 20

		const unanswered = []
		for (let i = groupStart + 1; i <= Math.min(groupEnd, 150); i++) {
			const stats = user.questionStats[i]
			if (!stats || (stats.correct === 0 && stats.wrong === 0)) {
				unanswered.push(i)
			}
		}
		return unanswered
	},

	// Test sessiyasini yaratish
	createSession: (chatId, questionIds, group = null) => {
		if (!dbData.sessions) dbData.sessions = {}
		dbData.sessions[chatId] = {
			questionIds: questionIds,
			current: 0,
			answers: [],
			startTime: Date.now(),
			group: group,
			totalQuestions: questionIds.length,
		}
		saveDB(dbData)
	},

	// Test sessiyasini olish
	getSession: chatId => {
		if (!dbData.sessions) return null
		return dbData.sessions[chatId] || null
	},

	// Javobni qayd etish — TUZATILDI: current++ olib tashlandi
	recordSessionAnswer: (chatId, answer) => {
		const session = db.getSession(chatId)
		if (session) {
			session.answers.push(answer)
			// current++ bu yerdan OLIB TASHLANDI — faqat nextQuestion ichida bo'ladi
			saveDB(dbData)
		}
	},

	// Keyingi savolga o'tish — faqat shu yerda current++
	nextQuestion: chatId => {
		const session = db.getSession(chatId)
		if (session) {
			session.current++
			saveDB(dbData)
		}
	},

	// Test sessiyasini tozalash
	clearSession: chatId => {
		if (dbData.sessions) {
			delete dbData.sessions[chatId]
			saveDB(dbData)
		}
	},

	// Barcha foydalanuvchilar statistikasi
	getAllUsersStats: () => {
		const stats = []
		for (const userId in dbData.users) {
			const user = dbData.users[userId]
			const accuracy =
				user.totalAttempts > 0
					? Math.round((user.totalCorrect / user.totalAttempts) * 100)
					: 0
			stats.push({
				userId: user.userId,
				username: user.username,
				totalCorrect: user.totalCorrect,
				totalAttempts: user.totalAttempts,
				accuracy: accuracy,
			})
		}
		return stats.sort((a, b) => b.totalCorrect - a.totalCorrect)
	},

	// Foydalanuvchi statistikasini olish
	getUserStats: userId => {
		const user = db.getUser(userId)
		const accuracy =
			user.totalAttempts > 0
				? Math.round((user.totalCorrect / user.totalAttempts) * 100)
				: 0
		return {
			totalCorrect: user.totalCorrect,
			totalAttempts: user.totalAttempts,
			accuracy: accuracy,
			questionStats: user.questionStats,
			groupStats: user.groupStats,
		}
	},

	// Qiyin savollarni olish
	getDifficultQuestions: (userId, limit = 10) => {
		const user = db.getUser(userId)
		const difficult = []

		for (const [qId, stats] of Object.entries(user.questionStats)) {
			if (stats.wrong > stats.correct) {
				difficult.push({
					id: parseInt(qId),
					correct: stats.correct,
					wrong: stats.wrong,
					ratio: stats.wrong / (stats.correct + 1),
				})
			}
		}

		return difficult.sort((a, b) => b.wrong - a.wrong).slice(0, limit)
	},

	// Barcha ma'lumotlarni o'chirish
	resetAllData: () => {
		dbData = { users: {}, sessions: {} }
		saveDB(dbData)
		console.log("✅ Barcha ma'lumotlar o'chirildi!")
	},
}

console.log('✅ DB moduli yuklandi!')
