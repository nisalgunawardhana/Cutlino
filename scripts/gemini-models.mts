// Lists the Gemini models your key can use (names only). Usage: node --env-file=.env --import tsx scripts/gemini-models.mts
import { GoogleGenAI } from '@google/genai'
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '' })
const names: string[] = []
for await (const m of await ai.models.list({ config: { pageSize: 100 } })) names.push(`${m.name?.replace('models/', '')}  [${(m.supportedActions ?? []).join(',')}]`)
console.log(names.filter((n) => /flash|pro|image/i.test(n)).join('\n'))
