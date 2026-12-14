export function form(batch) {
  function describe(el) {
    if (!el.isConnected || el.value || el.readOnly || el.multiple || el.matches(':disabled') ||
        el.closest('[hidden],[inert],[aria-hidden=true],[aria-disabled=true],[role=combobox]') ||
        !['text','email','tel','url','number','date','month','textarea','select-one'].includes(el.type) ||
        !el.getClientRects().length || getComputedStyle(el).visibility!=='visible') return
    for(let n=el;n;n=n.parentElement) if(getComputedStyle(n).opacity==='0') return
    const aria=(el.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>document.getElementById(id)?.innerText).join(' ').trim()
    const group=el.closest('fieldset,section,[role=group],[data-automation-id*=formField]')
    const hint=el.getAttribute('data-automation-id')||''
    const label=(aria || el.getAttribute('aria-label') || el.labels?.[0]?.innerText || group?.querySelector('label')?.innerText || el.placeholder || el.name || hint).trim()
    const section=group?.querySelector('legend,h2,h3,[role=heading]')?.innerText || group?.getAttribute('aria-label') || ''
    const text=[label,section,el.name,el.id,hint,el.autocomplete,el.placeholder].join(' ')
    if(!label || /password|passcode|one.time|\botp\b|captcha|cc-|card number|passport|national.id|\b(nik|nkk|ktp|ssn)\b|social.security|birth|religion|agama|gender|ethnic|disabil|sponsor|authori[sz]|salary|gaji|consent|signature|criminal|reference|veteran/i.test(text)) return
    const options=el.options ? Array.from(el.options).filter(o=>o.value && !o.matches(':disabled') && !o.hidden).map(o=>o.label) : undefined
    return {label:label.slice(0,180),section:section.slice(0,90),hint:hint.slice(0,80),type:el.type,options}
  }
  if(!batch){
    const fields=[], nodes=[]
    for(const el of document.querySelectorAll('input,textarea,select')){
      const info=describe(el)
      if(!info) continue
      fields.push({id:nodes.length,...info})
      nodes.push({el,info})
      if(nodes.length===60) break
    }
    const token=crypto.randomUUID()
    globalThis.jobReview={nodes,token,url:location.href}
    return {fields,token,host:location.host}
  }
  const review=globalThis.jobReview
  if(!review || review.token!==batch.token || review.url!==location.href) return -1
  delete globalThis.jobReview
  let count=0
  for(const {id,value} of batch.rows){
    const item=review.nodes[id]
    if(!item || !value || location.href!==review.url) continue
    const {el,info}=item
    if(JSON.stringify(describe(el))!==JSON.stringify(info)) continue
    const raw=info.options ? Array.from(el.options).find(o=>o.label===value && !o.matches(':disabled') && !o.hidden)?.value : value
    if(!raw || (el.maxLength>=0 && raw.length>el.maxLength)) continue
    const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set
    setter.call(el,raw)
    if(el.value!==raw || !el.validity.valid){setter.call(el,''); continue}
    el.dispatchEvent(new Event('input',{bubbles:true}))
    el.dispatchEvent(new Event('change',{bubbles:true}))
    if(el.value===raw) count++
  }
  return count
}
