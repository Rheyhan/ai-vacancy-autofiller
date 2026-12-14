chrome.action.onClicked.addListener(tab => {
  chrome.windows.create({type:'popup',width:510,height:750,
    url:chrome.runtime.getURL('panel.html?tab='+tab.id)})
})
