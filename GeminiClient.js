// geminiClient.js
import { GoogleGenerativeAI } from '@google/generative-ai'

class GeminiClient {
	constructor(apiKey) {
		this.genAI = new GoogleGenerativeAI(apiKey)
	}

	async chat(prompt, systemPrompt = null) {
		try {
			const model = this.genAI.getGenerativeModel({
				model: 'gemini-2.0-flash-exp',
				systemInstruction: systemPrompt || 'Siz yordamchi AI assistentsiz.',
			})

			const result = await model.generateContent(prompt)
			const response = await result.response
			return response.text()
		} catch (e) {
			console.error('Gemini API xato:', e.message)
			throw e
		}
	}

	async explainMistake(question, correct, userAnswer) {
		const prompt = `
Savol: ${question}
To'g'ri javob: ${correct}
Foydalanuvchi javobi: ${userAnswer}

Nima uchun noto'g'ri ekanligini 2-3 gap bilan qisqacha tushuntiring. O'zbek tilida javob bering.
`
		return this.chat(
			prompt,
			"Siz tajribali shifokor va tibbiyot o'qituvchisisiz.",
		)
	}

	async explainDetailed(question, correct, userAnswer) {
		const prompt = `
Savol: ${question}
To'g'ri javob: ${correct}
Foydalanuvchi javobi: ${userAnswer}

Bu mavzuni batafsil tushuntiring:
- Nima uchun to'g'ri javob shu
- Qanday mexanizm ishlaydi
- Klinik ahamiyati nima

5-8 gap yozing, ilmiy va batafsil bo'lsin. O'zbek tilida javob bering.
`
		return this.chat(
			prompt,
			"Siz tajribali shifokor va tibbiyot o'qituvchisisiz.",
		)
	}
}

export default GeminiClient
