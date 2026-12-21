import Dexie from 'dexie'
import { db, names, type Name, type Records, type MyLifeDB, refresh } from './data'
export const schemaVersion = 2
export interface Backup { app: 'mylife'; schemaVersion: number; exportedAt: string; tables: {[N in Name]: Records[N][]} }
export async function exportBackup(database: MyLifeDB = db): Promise<Backup> { return database.transaction('r', database.tables, async () => ({app:'mylife',schemaVersion,exportedAt:new Date().toISOString(),tables:Object.fromEntries(await Promise.all(names.map(async n=>[n,await database.table(n).toArray()]))) as Backup['tables']})) }
const required: Record<Name, Record<string,'string'|'number'|'boolean'|'object'>> = {
  exercises:{name:'string',bodyPart:'string',kind:'string',restSec:'number'}, gymSessions:{date:'string',startedAt:'string',endedAt:'string',memo:'string'}, gymSets:{sessionId:'string',exerciseId:'string',order:'number',weightKg:'number',reps:'number',done:'boolean',durationMin:'number',distanceKm:'number'}, golfPractices:{date:'string',place:'string',minutes:'number',balls:'object',memo:'string'}, golfProblems:{title:'string',category:'string',symptom:'string',status:'string',openedAt:'string'}, golfSolutions:{problemId:'string',content:'string',source:'string',effect:'string'}, golfPracticeItems:{practiceId:'string',problemId:'string',solutionId:'string',result:'string',memo:'string'}, pianoPieces:{title:'string',composer:'string',status:'string',targetBpm:'number'}, pianoPractices:{date:'string',pieceIds:'object',minutes:'number',bpm:'number',focus:'string',rating:'number',memo:'string'}, deviceButtons:{label:'string',icon:'string',group:'string',shortcutName:'string',order:'number'}, settings:{key:'string',value:'string'}
}
export function parseBackup(text: string): Backup {
  const b=JSON.parse(text)
  if(b.app!=='mylife'||![1,2].includes(b.schemaVersion)||!b.tables) throw new Error('지원하지 않는 mylife 백업입니다.')
  if(b.schemaVersion===1){for(const n of ['golfProblems','golfSolutions','golfPracticeItems'])b.tables[n]??=[];delete b.tables.golfRounds}
  for(const name of names) { if(!Array.isArray(b.tables[name])) throw new Error(`${name} 테이블이 없습니다.`); const ids=new Set(); for(const row of b.tables[name]) {
    if(!row || typeof row.id!=='string'||ids.has(row.id)||typeof row.createdAt!=='string') throw new Error(`${name}: 잘못된 레코드입니다.`); ids.add(row.id)
    if(b.schemaVersion===1) { row.deletedAt ??= null; row.updatedAt ??= row.createdAt; if(name==='exercises') row.restSec ??=90 }
    if(typeof row.updatedAt!=='string'||!(row.deletedAt===null||typeof row.deletedAt==='string')) throw new Error('잘못된 변경 정보입니다.')
    for(const [field,type] of Object.entries(required[name])) if(typeof row[field]!==type||(type==='number'&&(!Number.isFinite(row[field])||row[field]<0))) throw new Error(`${name}: ${field} 값이 올바르지 않습니다.`)
    if(name==='pianoPractices'&&(!Array.isArray(row.pieceIds)||row.pieceIds.some((p:unknown)=>typeof p!=='string'))) throw new Error('잘못된 곡 목록입니다.')
    if(name==='golfPractices'&&(!Array.isArray(row.balls)||row.balls.some((p:{club:unknown;count:unknown})=>!p||typeof p.club!=='string'||typeof p.count!=='number'||!Number.isFinite(p.count)||p.count<0))) throw new Error('잘못된 클럽 목록입니다.')
  }} b.schemaVersion=schemaVersion; return b
}
export async function importBackup(text: string, database: MyLifeDB = db) { const backup=parseBackup(text), safety=await exportBackup(database); const recovery=new Dexie(`${database.name}-recovery`); recovery.version(1).stores({snapshots:'++id,createdAt'}); try {await recovery.table('snapshots').add({createdAt:new Date().toISOString(),json:JSON.stringify(safety)})} finally {recovery.close()} await database.transaction('rw',database.tables,async()=>{for(const name of names){await database.table(name).clear();await database.table(name).bulkAdd(backup.tables[name])}}); refresh() }
export function download(text: string, filename: string) { const url=URL.createObjectURL(new Blob([text],{type:'application/json'})); const a=document.createElement('a'); a.href=url; a.download=filename; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000) }
