import 'dotenv/config'
import Groq from 'groq-sdk'
import TelegramBot from 'node-telegram-bot-api'
import { db } from './db.js'
import { questions } from './questions.js'

const BOT_TOKEN = process.env.BOT_TOKEN
const GROQ_API_KEY = process.env.GROQ_API_KEY

if (!BOT_TOKEN) {
	console.error('❌ BOT_TOKEN topilmadi!')
	process.exit(1)
}

// Groq AI client
let groq = null
let AI_ACTIVE = false

if (GROQ_API_KEY) {
	try {
		groq = new Groq({ apiKey: GROQ_API_KEY })
		AI_ACTIVE = true
		console.log('✅ Groq AI ulandi!')
	} catch (e) {
		console.log('⚠️ Groq AI ulanish xatosi:', e.message)
	}
} else {
	console.log('⚠️ Groq API kaliti topilmadi, AI tushuntirishlari ishlamaydi')
}

const bot = new TelegramBot(BOT_TOKEN, { polling: true })
const QUESTIONS_PER_GROUP = 20
const TOTAL_GROUPS = Math.ceil(questions.length / QUESTIONS_PER_GROUP)

// ======================== AI FUNKSIYALARI ========================
async function explainCorrectAnswer(question, correct, userAnswer, isCorrect) {
	if (!groq) {
		if (isCorrect) {
			return `Siz to'g'ri javob berdingiz. To'g'ri javob: *${correct}*.`
		}
		return `To'g'ri javob: *${correct}*. Siz tanlagan variant: ${userAnswer}.`
	}
	try {
		const response = await groq.chat.completions.create({
			model: 'llama-3.3-70b-versatile',
			messages: [
				{
					role: 'system',
					content:
						"Siz tajribali shifokor va tibbiyot o'qituvchisisiz. O'zbek tilida javob bering.",
				},
				{
					role: 'user',
					content: `Savol: ${question}\nTo'g'ri javob: ${correct}\nFoydalanuvchi javobi: ${userAnswer}\nFoydalanuvchi javobi holati: ${isCorrect ? "to'g'ri" : "noto'g'ri"}\n\nNima uchun to'g'ri javob shu ekanligini juda qisqa va aniq 1-2 gap bilan tushuntiring.`,
				},
			],
			max_tokens: 120,
			temperature: 0.2,
		})
		return response.choices[0].message.content
	} catch (e) {
		console.error('Groq AI xato:', e.message)
		if (isCorrect) {
			return `Siz to'g'ri javob berdingiz. To'g'ri javob: *${correct}*.`
		}
		return `To'g'ri javob: *${correct}*. Siz tanlagan variant: ${userAnswer}.`
	}
}

async function explainDetailed(question, correct, userAnswer) {
	if (!groq) {
		return '⚠️ AI tushuntirishlar uchun Groq API kaliti kerak.'
	}
	try {
		const response = await groq.chat.completions.create({
			model: 'llama-3.3-70b-versatile',
			messages: [
				{
					role: 'system',
					content:
						"Siz tajribali shifokor va tibbiyot o'qituvchisisiz. O'zbek tilida batafsil, ilmiy tushuntiring.",
				},
				{
					role: 'user',
					content: `Savol: ${question}\nTo'g'ri javob: ${correct}\nFoydalanuvchi javobi: ${userAnswer}\n\nBu mavzuni batafsil tushuntiring: nima uchun to'g'ri javob shu, qanday mexanizm ishlaydi, klinik ahamiyati nima. 5-8 gap yozing.`,
				},
			],
			max_tokens: 800,
			temperature: 0.7,
		})
		return response.choices[0].message.content
	} catch (e) {
		console.error('Groq AI detail xato:', e.message)
		return "❌ AI javob bera olmadi. Keyinroq urinib ko'ring."
	}
}

// ======================== MENYU ========================
const QUICK_MENU = {
	reply_markup: {
		keyboard: [
			['📚 Testlar', '👤 Profil'],
			['📊 Statistika', '❓ Yordam'],
			['⚙️ Sozlamalar', '🔄 Qayta ishga tushirish'],
			['🧪 AI test'],
		],
		resize_keyboard: true,
		one_time_keyboard: false,
	},
}

// ======================== YORDAMCHI FUNKSIYALAR ========================
function showQuickMenu(chatId) {
	const aiStatus = AI_ACTIVE ? '✅ AI faol' : "⚠️ AI o'chirilgan"
	const session = db.getSession(chatId)
	let activeTestMsg = ''
	if (session) {
		const progress = Math.floor(
			(session.current / session.totalQuestions) * 100,
		)
		activeTestMsg =
			`\n\n⚠️ *Sizda faol test mavjud!*\n` +
			`📊 Progress: ${progress}% (${session.current}/${session.totalQuestions})\n` +
			`➡️ Davom etish uchun /continue yozing\n` +
			`⏹ To'xtatish uchun /stop yozing`
	}

	bot.sendMessage(
		chatId,
		`🔽 *Tezkor menyu*\n\n` +
			`📚 *Testlar* - Test boshlash\n` +
			`👤 *Profil* - Statistika ko'rish\n` +
			`📊 *Statistika* - Batafsil tahlil\n` +
			`❓ *Yordam* - Yordam olish\n` +
			`🧪 *AI test* - AI ishlashini tekshirish\n\n` +
			`🤖 AI holati: ${aiStatus}${activeTestMsg}\n\n` +
			`💡 *Maslahat:* Pastdagi tugmalardan foydalaning!`,
		{ parse_mode: 'Markdown', ...QUICK_MENU },
	)
}

async function handleAITest(chatId) {
	if (!groq) {
		bot.sendMessage(
			chatId,
			`❌ *AI ishlamayapti*\n\nSabab: Groq API kaliti topilmadi.\n\n` +
				`AI'ni yoqish uchun:\n1. .env faylini oching\n2. GROQ_API_KEY=gsk_... qo'shing\n3. Botni qayta ishga tushiring\n\n` +
				`🔗 API kalit olish: https://console.groq.com`,
			{ parse_mode: 'Markdown', ...QUICK_MENU },
		)
		return
	}

	bot.sendMessage(chatId, '🧪 *AI test boshlandi...*', {
		parse_mode: 'Markdown',
	})

	try {
		const response = await groq.chat.completions.create({
			model: 'llama-3.3-70b-versatile',
			messages: [
				{
					role: 'user',
					content:
						'Salom! O\'zbek tilida qisqa javob ber. "AI ishlayapti!" deb yoz.',
				},
			],
			max_tokens: 50,
			temperature: 0.7,
		})

		const aiResponse = response.choices[0].message.content
		bot.sendMessage(
			chatId,
			`✅ *AI test muvaffaqiyatli!*\n\n🤖 AI javobi: "${aiResponse}"\n\n🎉 AI to'liq ishlayapti!`,
			{ parse_mode: 'Markdown', ...QUICK_MENU },
		)
	} catch (e) {
		console.error('AI test xatosi:', e.message)
		bot.sendMessage(
			chatId,
			`❌ *AI test muvaffaqiyatsiz!*\n\nXatolik: ${e.message}`,
			{ parse_mode: 'Markdown', ...QUICK_MENU },
		)
	}
}

async function showProfile(chatId, userId) {
	const user = db.getUser(userId)
	const accuracy =
		user.totalAttempts > 0
			? Math.round((user.totalCorrect / user.totalAttempts) * 100)
			: 0

	let groupProgress = ''
	for (let group = 1; group <= TOTAL_GROUPS; group++) {
		const start = (group - 1) * QUESTIONS_PER_GROUP + 1
		const end = Math.min(group * QUESTIONS_PER_GROUP, questions.length)
		const progress = db.getGroupProgress(userId, group)
		const filled = Math.floor(progress.progress / 5)
		const bar = '█'.repeat(filled) + '░'.repeat(20 - filled)
		groupProgress += `\n📚 ${start}-${end}: ${bar} ${progress.progress}% (${progress.correct}/${progress.total})`
	}

	const keyboard = {
		reply_markup: {
			inline_keyboard: [
				[{ text: '📊 Batafsil statistika', callback_data: 'menu_stats' }],
				[{ text: '📚 Test boshlash', callback_data: 'menu_tests' }],
				[{ text: '🧪 AI test', callback_data: 'ai_test' }],
			],
		},
	}

	bot.sendMessage(
		chatId,
		`👤 *Mening profilim*\n\n` +
			`🆔 ID: ${userId}\n` +
			`📊 Jami testlar: ${user.totalAttempts}\n` +
			`✅ To'g'ri javoblar: ${user.totalCorrect}\n` +
			`📈 Aniqlik: ${accuracy}%\n` +
			`🤖 AI holati: ${AI_ACTIVE ? '✅ Faol' : "⚠️ O'chirilgan"}\n\n` +
			`*Guruhlar bo'yicha progress:*${groupProgress}\n\n` +
			`🎯 Maqsad: Barcha ${questions.length} ta savolni to'g'ri javoblang!`,
		{ parse_mode: 'Markdown', ...keyboard },
	)
}

function showLearningStats(chatId, userId) {
	const user = db.getUser(userId)

	const difficultQuestions = []
	for (const [qId, stats] of Object.entries(user.questionStats)) {
		const questionId = parseInt(qId)
		if (stats.wrong > stats.correct) {
			const q = questions.find(q => q.id === questionId)
			if (q) {
				difficultQuestions.push({
					id: q.id,
					text: q.question.substring(0, 40),
					wrong: stats.wrong,
					correct: stats.correct,
				})
			}
		}
	}
	difficultQuestions.sort((a, b) => b.wrong - a.wrong)

	let difficultText =
		difficultQuestions.length > 0
			? difficultQuestions
					.slice(0, 5)
					.map(
						q =>
							`• Savol ${q.id}: ${q.wrong} marta xato, ${q.correct} marta to'g'ri`,
					)
					.join('\n')
			: 'Hali qiyin savollar aniqlanmagan'

	const keyboard = {
		reply_markup: {
			inline_keyboard: [
				[
					{
						text: '📖 Qiyin savollarni takrorlash',
						callback_data: 'repeat_difficult',
					},
				],
				[{ text: '🧪 AI test', callback_data: 'ai_test' }],
			],
		},
	}

	bot.sendMessage(
		chatId,
		`📊 *O'quv statistikasi*\n\n` +
			`*Jami ko'rsatkichlar:*\n` +
			`✅ To'g'ri javoblar: ${user.totalCorrect}\n` +
			`❌ Xato javoblar: ${user.totalAttempts - user.totalCorrect}\n` +
			`📈 Aniqlik: ${user.totalAttempts > 0 ? Math.round((user.totalCorrect / user.totalAttempts) * 100) : 0}%\n\n` +
			`*Qiyin savollar:*\n${difficultText}\n\n` +
			`💡 *Tavsiya:* Qiyin savollarni takrorlash orqali bilimingizni mustahkamlang.`,
		{ parse_mode: 'Markdown', ...keyboard },
	)
}

function showTestGroups(chatId) {
	const groups = []
	for (let group = 1; group <= TOTAL_GROUPS; group++) {
		const start = (group - 1) * QUESTIONS_PER_GROUP + 1
		const end = Math.min(group * QUESTIONS_PER_GROUP, questions.length)
		groups.push([
			{
				text: `📚 ${start}-${end} - savollar`,
				callback_data: `group_${group}`,
			},
		])
	}

	bot.sendMessage(
		chatId,
		`📚 *Test guruhlari*\n\n` +
			`${questions.length} ta savol ${QUESTIONS_PER_GROUP} tadan guruhlarga bo'lingan.\n\n` +
			`Guruhni tanlang va o'z bilimingizni sinab ko'ring!`,
		{ parse_mode: 'Markdown', reply_markup: { inline_keyboard: groups } },
	)
}

function showGroupInfo(chatId, userId, group) {
	const progress = db.getGroupProgress(userId, group)
	const unanswered = db.getUnansweredQuestions(userId, group)

	const filled = Math.floor(progress.progress / 5)
	const progressBar = '█'.repeat(filled) + '░'.repeat(20 - filled)

	let statusEmoji =
		progress.correct === progress.total && progress.total > 0
			? "✅ To'liq o'zlashtirilgan"
			: progress.correct > 0
				? "🟡 Qisman o'zlashtirilgan"
				: "❌ O'zlashtirilmagan"

	const keyboard = {
		reply_markup: {
			inline_keyboard: [
				[{ text: '🚀 Test boshlash', callback_data: `start_test_${group}` }],
				[
					{
						text: "📋 Savollar ro'yxati",
						callback_data: `questions_list_${group}`,
					},
				],
				[{ text: '🔙 Orqaga', callback_data: 'menu_tests' }],
			],
		},
	}

	bot.sendMessage(
		chatId,
		`📚 *${progress.start}-${progress.end} savollar guruhi*\n\n` +
			`📊 Progress: ${progressBar} ${progress.progress}%\n` +
			`✅ To'g'ri: ${progress.correct}/${progress.total}\n` +
			`📝 Qolgan: ${unanswered.length} ta savol\n` +
			`📈 Holat: ${statusEmoji}\n\n` +
			`Test boshlash orqali o'z bilimingizni sinab ko'ring!`,
		{ parse_mode: 'Markdown', ...keyboard },
	)
}

function showQuestionsList(chatId, userId, group) {
	const progress = db.getGroupProgress(userId, group)

	let listText = ''
	for (const q of progress.questions) {
		let emoji = '❌'
		if (q.correct > 0 && q.wrong === 0) emoji = '✅'
		else if (q.correct > 0 && q.wrong > 0) emoji = '🟡'
		else if (q.wrong > 0) emoji = '🔴'
		listText += `${emoji} Savol ${q.id}\n`
	}

	bot.sendMessage(
		chatId,
		`📋 *${progress.start}-${progress.end} savollar ro'yxati*\n\n` +
			`${listText}\n` +
			`✅ - To'g'ri javob berilgan\n` +
			`🟡 - Ba'zan to'g'ri, ba'zan xato\n` +
			`🔴 - Ko'p xato qilingan\n` +
			`❌ - Hech qachon javob berilmagan`,
		{
			parse_mode: 'Markdown',
			reply_markup: {
				inline_keyboard: [
					[{ text: '🔙 Orqaga', callback_data: `group_${group}` }],
				],
			},
		},
	)
}

function showHelp(chatId) {
	bot.sendMessage(
		chatId,
		`❓ *Yordam - Botdan foydalanish*\n\n` +
			`*Asosiy komandalar:*\n` +
			`/start - Botni ishga tushirish\n` +
			`/continue - Faol testni davom ettirish\n` +
			`/stop - Testni to'xtatish\n` +
			`/help - Yordam\n\n` +
			`*Test tizimi:*\n` +
			`• ${questions.length} ta tibbiy savol\n` +
			`• ${QUESTIONS_PER_GROUP} tadan guruhlarga bo'lingan\n` +
			`• Har bir savol uchun statistika saqlanadi\n` +
			`• Qiyin savollarni takrorlash imkoniyati\n` +
			`• ${AI_ACTIVE ? '✅ AI tushuntirishlari faol' : "⚠️ AI tushuntirishlari o'chirilgan"}\n\n` +
			`📞 Savol va takliflar uchun: @support`,
		{
			parse_mode: 'Markdown',
			reply_markup: {
				inline_keyboard: [
					[{ text: '📚 Test boshlash', callback_data: 'menu_tests' }],
					[{ text: '👤 Profil', callback_data: 'menu_profile' }],
				],
			},
		},
	)
}

// ======================== TEST FUNKSIYALARI ========================
function startTest(chatId, userId, group) {
	const existing = db.getSession(chatId)
	if (existing) {
		const progress = Math.floor(
			(existing.current / existing.totalQuestions) * 100,
		)
		bot.sendMessage(
			chatId,
			`⚠️ *Sizda faol test mavjud!*\n\n` +
				`📊 Progress: ${progress}% (${existing.current}/${existing.totalQuestions})\n\n` +
				`▶️ Davom ettirish yoki ⏹ to'xtatishni tanlang:`,
			{
				parse_mode: 'Markdown',
				reply_markup: {
					inline_keyboard: [
						[{ text: '▶️ Davom ettirish', callback_data: 'continue_test' }],
						[{ text: "⏹ To'xtatish", callback_data: 'stop_test' }],
					],
				},
			},
		)
		return
	}

	const start = (group - 1) * QUESTIONS_PER_GROUP + 1
	const end = Math.min(group * QUESTIONS_PER_GROUP, questions.length)

	// Barcha guruh savollarini yig'ish
	const allQuestionIds = []
	for (let i = start; i <= end; i++) {
		if (questions.find(q => q.id === i)) {
			allQuestionIds.push(i)
		}
	}

	// O'tilmagan savollar bo'lsa — shularni ko'rsat, aks holda barchasini
	const unanswered = db.getUnansweredQuestions(userId, group)
	const questionIds = unanswered.length > 0 ? unanswered : allQuestionIds

	db.createSession(chatId, questionIds, group)

	bot.sendMessage(
		chatId,
		`🚀 *Test boshlandi!*\n\n` +
			`📚 Guruh: ${start}-${end}\n` +
			`📝 Jami savollar: ${questionIds.length}\n` +
			`🤖 ${AI_ACTIVE ? 'AI tushuntirishlari faol' : "AI tushuntirishlari o'chirilgan"}\n\n` +
			`Omad tilaymiz! ✨`,
		{ parse_mode: 'Markdown', ...QUICK_MENU },
	)

	sendQuestion(chatId)
}

function continueTest(chatId) {
	const session = db.getSession(chatId)
	if (!session) {
		bot.sendMessage(
			chatId,
			'❌ Faol test topilmadi! Yangi test boshlash uchun 📚 Testlar tugmasini bosing.',
			QUICK_MENU,
		)
		return
	}

	const progress = Math.floor((session.current / session.totalQuestions) * 100)
	bot.sendMessage(
		chatId,
		`▶️ *Test davom ettirilmoqda...*\n\n📊 Progress: ${progress}% (${session.current}/${session.totalQuestions})`,
		{ parse_mode: 'Markdown' },
	)

	sendQuestion(chatId)
}

function sendQuestion(chatId) {
	const session = db.getSession(chatId)
	if (!session || session.current >= session.questionIds.length) {
		return finishTest(chatId)
	}

	const qId = session.questionIds[session.current]
	const q = questions.find(x => x.id === qId)

	if (!q) {
		// Savol topilmasa keyingisiga o'tish
		db.nextQuestion(chatId)
		return sendQuestion(chatId)
	}

	const num = session.current + 1

	const keyboard = {
		reply_markup: {
			inline_keyboard: q.options.map((o, i) => [
				{
					text: `${String.fromCharCode(65 + i)}) ${o}`,
					callback_data: `answer_${i}`,
				},
			]),
		},
	}

	bot.sendMessage(
		chatId,
		`📋 *Savol ${num}/${session.totalQuestions}*\n\n${q.question}`,
		{ parse_mode: 'Markdown', ...keyboard },
	)
}

async function finishTest(chatId) {
	const session = db.getSession(chatId)
	if (!session) return

	const correct = session.answers.filter(a => a.correct).length
	const wrong = session.answers.filter(a => !a.correct)
	const accuracy =
		session.totalQuestions > 0
			? Math.round((correct / session.totalQuestions) * 100)
			: 0

	const elapsed = Date.now() - session.startTime
	const minutes = Math.floor(elapsed / 60000)
	const seconds = Math.floor((elapsed % 60000) / 1000)

	// Statistikani saqlash — userId = chatId
	for (const answer of session.answers) {
		db.recordAnswer(chatId, answer.qId, answer.correct, session.group)
	}

	const groupProgress = session.group
		? db.getGroupProgress(chatId, session.group).progress
		: 0

	bot.sendMessage(
		chatId,
		`✅ *Test yakunlandi!*\n\n` +
			`📊 *Natijalar:*\n` +
			`✅ To'g'ri: ${correct}\n` +
			`❌ Xato: ${wrong.length}\n` +
			`📈 Aniqlik: ${accuracy}%\n` +
			`⏱ Vaqt: ${minutes} min ${seconds} sek\n` +
			(session.group ? `🎯 Guruh progressi: ${groupProgress}%` : ''),
		{ parse_mode: 'Markdown', ...QUICK_MENU },
	)

	db.clearSession(chatId)
}

// ======================== KOMANDALAR ========================
bot.onText(/\/start/, msg => {
	const userId = msg.chat.id
	db.updateUser(userId, { username: msg.from.username })
	showQuickMenu(userId)
})

bot.onText(/\/continue/, msg => {
	continueTest(msg.chat.id)
})

bot.onText(/\/stop/, msg => {
	db.clearSession(msg.chat.id)
	bot.sendMessage(msg.chat.id, '⏹ Test bekor qilindi.', QUICK_MENU)
})

bot.onText(/\/help/, msg => {
	showHelp(msg.chat.id)
})

// Tezkor menyu tugmalari
bot.onText(/📚 Testlar/, msg => showTestGroups(msg.chat.id))
bot.onText(/👤 Profil/, msg => showProfile(msg.chat.id, msg.chat.id))
bot.onText(/📊 Statistika/, msg => showLearningStats(msg.chat.id, msg.chat.id))
bot.onText(/❓ Yordam/, msg => showHelp(msg.chat.id))
bot.onText(/🧪 AI test/, msg => handleAITest(msg.chat.id))
bot.onText(/🔄 Qayta ishga tushirish/, msg => showQuickMenu(msg.chat.id))

bot.onText(/⚙️ Sozlamalar/, msg => {
	const aiStatus = AI_ACTIVE ? '✅ AI faol (Groq)' : "⚠️ AI o'chirilgan"
	bot.sendMessage(
		msg.chat.id,
		`⚙️ *Sozlamalar*\n\n` +
			`${aiStatus}\n\n` +
			`*Guruhlar:* ${TOTAL_GROUPS} ta\n` +
			`*Har bir guruhda:* ${QUESTIONS_PER_GROUP} ta savol\n` +
			`*Jami savol:* ${questions.length}\n\n` +
			`*Komandalar:*\n` +
			`/continue - Faol testni davom ettirish\n` +
			`/stop - Testni to'xtatish`,
		{ parse_mode: 'Markdown', ...QUICK_MENU },
	)
})

// ======================== CALLBACK HANDLER ========================
bot.on('callback_query', async query => {
	const chatId = query.message.chat.id
	const userId = chatId
	const data = query.data

	bot.answerCallbackQuery(query.id)

	if (data === 'menu_profile') {
		showProfile(chatId, userId)
	} else if (data === 'menu_stats') {
		showLearningStats(chatId, userId)
	} else if (data === 'menu_tests') {
		showTestGroups(chatId)
	} else if (data === 'ai_test') {
		handleAITest(chatId)
	} else if (data === 'continue_test') {
		continueTest(chatId)
	} else if (data === 'stop_test') {
		db.clearSession(chatId)
		bot.sendMessage(chatId, '⏹ Test bekor qilindi.', QUICK_MENU)
		showQuickMenu(chatId)
	} else if (data === 'repeat_difficult') {
		const user = db.getUser(userId)
		const difficult = []
		for (const [qId, stats] of Object.entries(user.questionStats)) {
			const id = parseInt(qId)
			if (stats.wrong > stats.correct) {
				difficult.push(id)
			}
		}
		if (difficult.length > 0) {
			const toRepeat = difficult.slice(0, 20)
			db.createSession(chatId, toRepeat, null)
			bot.sendMessage(
				chatId,
				`🎯 *Qiyin savollar takrorlanmoqda* (${toRepeat.length} ta)`,
				{ parse_mode: 'Markdown' },
			)
			sendQuestion(chatId)
		} else {
			bot.sendMessage(chatId, "🎉 Ajoyib! Sizda qiyin savollar yo'q!", {
				parse_mode: 'Markdown',
			})
		}
	} else if (data.startsWith('group_')) {
		const group = parseInt(data.split('_')[1])
		showGroupInfo(chatId, userId, group)
	} else if (data.startsWith('start_test_')) {
		const group = parseInt(data.split('_')[2])
		startTest(chatId, userId, group)
	} else if (data.startsWith('questions_list_')) {
		const group = parseInt(data.split('_')[2])
		showQuestionsList(chatId, userId, group)
	} else if (data.startsWith('detail_')) {
		const parts = data.split('_')
		const qId = parseInt(parts[1])
		const chosenIdx = parseInt(parts[2])
		const q = questions.find(x => x.id === qId)

		if (q && AI_ACTIVE) {
			bot.sendMessage(chatId, '⏳ Batafsil tushuntirish tayyorlanmoqda...', {
				parse_mode: 'Markdown',
			})
			const detailed = await explainDetailed(
				q.question,
				q.options[q.answer],
				q.options[chosenIdx],
			)
			bot.sendMessage(chatId, `📖 *Batafsil tushuntirish:*\n\n${detailed}`, {
				parse_mode: 'Markdown',
			})
		} else if (!AI_ACTIVE) {
			bot.sendMessage(
				chatId,
				'⚠️ Batafsil tushuntirish uchun Groq API kaliti kerak!',
				{
					parse_mode: 'Markdown',
				},
			)
		}
	} else if (data.startsWith('next_question_')) {
		const expectedIndex = parseInt(data.split('_')[2])
		const session = db.getSession(chatId)

		if (!session) {
			bot.sendMessage(chatId, "вљ пёЏ Faol test yo'q!", QUICK_MENU)
			return
		}

		if (session.current !== expectedIndex) {
			return
		}

		try {
			await bot.editMessageReplyMarkup(
				{ inline_keyboard: [] },
				{ chat_id: chatId, message_id: query.message.message_id },
			)
		} catch (e) {
			// Xabar klaviaturasi allaqachon yangilangan bo'lishi mumkin
		}

		sendQuestion(chatId)
	} else if (data.startsWith('answer_')) {
		// ======================== ASOSIY TUZATISH ========================
		const session = db.getSession(chatId)
		if (!session) {
			bot.sendMessage(chatId, "⚠️ Faol test yo'q!", QUICK_MENU)
			return
		}

		// Agar sessiya tugagan bo'lsa
		if (session.current >= session.questionIds.length) {
			return finishTest(chatId)
		}

		const chosen = parseInt(data.replace('answer_', ''))
		const qId = session.questionIds[session.current]
		const q = questions.find(x => x.id === qId)

		if (!q) {
			db.nextQuestion(chatId)
			setTimeout(() => sendQuestion(chatId), 500)
			return
		}

		const isCorrect = chosen === q.answer

		// 1. Avval javobni saqlash (current++ YO'Q bu yerda)
		db.recordSessionAnswer(chatId, { qId, chosen, correct: isCorrect })

		// 2. Klaviaturani yangilash — to'g'ri/xato ko'rsatish
		const updatedKeyboard = q.options.map((o, i) => {
			let prefix = ''
			if (i === q.answer) prefix = '✅ '
			else if (i === chosen && !isCorrect) prefix = '❌ '
			return [
				{
					text: `${prefix}${String.fromCharCode(65 + i)}) ${o}`,
					callback_data: 'done',
				},
			]
		})

		try {
			bot.editMessageReplyMarkup(
				{ inline_keyboard: updatedKeyboard },
				{ chat_id: chatId, message_id: query.message.message_id },
			)
		} catch (e) {
			// Xabar o'chirilgan bo'lsa e'tibor berma
		}

		let explanation = ''
		try {
			explanation = await explainCorrectAnswer(
				q.question,
				q.options[q.answer],
				q.options[chosen],
				isCorrect,
			)
		} catch (e) {
			console.error('Javob tushuntirish xatosi:', e.message)
			explanation = `To'g'ri javob: *${q.options[q.answer]}*.`
		}

		await bot.sendMessage(
			chatId,
			`${isCorrect ? "[TO'G'RI] *To'g'ri!*" : "[XATO] *Noto'g'ri!*"}\n\n` +
				`To'g'ri javob: *${q.options[q.answer]}*\n` +
				`Siz tanladingiz: ${q.options[chosen]}\n\n` +
				`*Nima uchun shu javob to'g'ri:*\n${explanation}`,
			{
				parse_mode: 'Markdown',
				reply_markup: {
					inline_keyboard: [
						[
							{
								text: 'Batafsil',
								callback_data: `detail_${q.id}_${chosen}`,
							},
							{
								text: 'Keyingi savol',
								callback_data: `next_question_${session.current + 1}`,
							},
						],
					],
				},
			},
		)

		// 3. current++ shu yerda saqlanadi, lekin keyingi savol faqat tugma bosilganda chiqadi
		db.nextQuestion(chatId)
	}
})

console.log('🤖 Tibbiyot quiz-boti ishga tushdi!')
console.log(`📚 Jami savollar: ${questions.length}`)
console.log(`📚 Har bir guruh: ${QUESTIONS_PER_GROUP} ta savol`)
console.log(`📚 Guruhlar soni: ${TOTAL_GROUPS}`)
console.log(`🤖 AI holati: ${AI_ACTIVE ? '✅ Faol (Groq)' : "⚠️ O'chirilgan"}`)
