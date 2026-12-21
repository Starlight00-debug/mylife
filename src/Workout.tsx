import { useState } from 'react'
import Gym from './Gym'
import Golf from './Golf'
export default function Workout({initial='헬스'}:{initial?:string}) {const [mode,setMode]=useState(initial);return <><p className="eyebrow">MOVE AT YOUR OWN PACE</p><h1>움직이는 하루<span className="accent">.</span></h1><div className="segmented">{['헬스','골프'].map(m=><button className={mode===m?'active':''} key={m} onClick={()=>setMode(m)}>{m}</button>)}</div><div hidden={mode!=='헬스'}><Gym/></div><div hidden={mode!=='골프'}><Golf/></div></>}
