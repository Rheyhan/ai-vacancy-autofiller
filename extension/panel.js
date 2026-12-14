import {form} from './form.js'
import {exact} from './suggest.js'
const $=s=>document.querySelector(s)
const tabId=Number(new URLSearchParams(location.search).get('tab'))
const profile=$('#profile'), scan=$('#scan'), fill=$('#fill'), status=$('#status'), file=$('#file')
let review, controls=[]
profile.value=(await chrome.storage.session.get('profile')).profile||''
function reset(){
  $('main').replaceChildren()
  $('footer').hidden=true
  status.textContent=''
  controls=[]
  review=null
}
profile.oninput=reset
file.onchange=async()=>{
  reset()
  const f=file.files[0]
  if(!f)return
  profile.value=''
  if(f.size>100000) {status.textContent='Choose a text file under 100 KB.';return}
  profile.value=await f.text()
  file.value=''
}
$('#clear').onclick=async()=>{
  reset(); profile.value=file.value=''; $('#source').open=true
  await chrome.storage.session.remove('profile')
  status.textContent='Session profile cleared. Close any other review windows.'
}
function row(field,value){
  const section=document.createElement('section'), label=document.createElement('label')
  const pick=document.createElement('input'), answer=document.createElement(field.options?'select':field.type==='textarea'?'textarea':'input')
  pick.className='pick'; pick.type='checkbox'
  label.append(pick,[field.section,field.label].filter(Boolean).join(' / '))
  answer.className='answer'; answer.setAttribute('aria-label',field.label)
  if(field.options){
    answer.add(new Option('Choose an option',''))
    for(const opt of field.options) answer.add(new Option(opt,opt))
  }else answer.placeholder='No match. Enter a value or skip.'
  answer.value=value||''
  pick.checked=!!answer.value
  answer.oninput=()=>pick.checked=!!answer.value.trim()
  section.append(label,answer); $('main').append(section)
  controls.push({id:field.id,pick,answer})
}
function lock(flag){ for(const el of [scan,fill,file,profile,$('#clear')]) el.disabled=flag }
scan.onclick=async()=>{
  reset()
  const text=profile.value.trim()
  if(!text || text.length>30000){status.textContent='Provide 1 to 30,000 characters.';return}
  const tab=await chrome.tabs.get(tabId)
  const origin=new URL(tab.url).origin+'/*'
  const askSite=await new Promise(resolve=>chrome.permissions.request({origins:[origin]},resolve))
  if(!askSite){status.textContent='Allow access to this job site to scan fields.';return}
  lock(true)
  try{
    await chrome.storage.session.set({profile:text})
    const [doc]=await chrome.scripting.executeScript({target:{tabId},func:form})
    const {fields,token,host}=doc.result
    if(!fields.length){status.textContent='No supported empty fields found on '+host;return}
    review={token,documentId:doc.documentId}
    $('#source').open=false
    for(const f of fields) row(f,exact(text,f))
    status.textContent=`${host} — exact profile matches only. Unmatched values stay blank. Review every selected value.`
  }catch{status.textContent='Cannot read this tab. Reopen the extension on the application page.'}
  finally{lock(false)}
}
fill.onclick=async()=>{
  const rows=controls.filter(c=>c.pick.checked && c.answer.value.trim()).map(c=>({id:c.id,value:c.answer.value.trim()}))
  if(!review || !rows.length){status.textContent='Select at least one answer.';return}
  lock(true)
  let message='Page changed. Review the page and scan again.'
  try{
    const [doc]=await chrome.scripting.executeScript({target:{tabId,documentIds:[review.documentId]},func:form,args:[{token:review.token,rows}]})
    if(doc.result>=0)message=`Filled ${doc.result} of ${rows.length}. Check the application for skipped or invalid values. Submit manually.`
  }catch{}finally{reset(); lock(false); status.textContent=message}
}
