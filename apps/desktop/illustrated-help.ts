const guides = {
  framing:{
    title:'鏡頭取景與機位',
    alt:'小窗裡書架在右邊。框往右拖會選到更多書架，人物在自拍預覽往左移。送出時書架在左側，畫面沒有框線。',
    steps:[
      '在「鏡頭取景」把滑鼠移到框內。滾輪往上或按「＋」放大，按住拖曳，放開就停。畫面最多放大到 3 倍。',
      '小窗和預覽像照鏡子，送出的左右維持原方向。框線和遮罩只在小窗顯示。',
      '按「＋ 儲存 1」，選常用名稱或自行輸入，按「儲存機位」。另外兩格也能這樣儲存。',
      '點名稱切換，移動途中也可接手拖曳。按旁邊的筆形按鈕可改名、用目前取景更新或清除。',
      '「回到原構圖」回到這個人物的起始畫面。要更改起始畫面，先停止輸出，在主視窗按「調整輸出取景」並套用。'
    ]
  },
  materials:{
    title:'照片與三張素材',
    alt:'同一位戴眼鏡的示範人物與書房，拆成透明背景人物和保留椅子的空房間。對照錯誤的裁切、白底和殘影。',
    steps:[
      '按「選擇照片」，挑一張臉部清楚的單人照。先把第一輪指令和附件交給圖片 AI，匯入完整場景，確認人物和房間。',
      '用「複製人物去背指令」和「複製空房間指令」分別取圖。兩次都附上同一張已確認的完整場景。',
      '人物四周要真的透明。椅子、桌子都留在無人的房間。保留完整畫布，一次匯入兩張 PNG，確認三張素材後再製作人物。'
    ]
  },
  windows:{
    title:'Windows 鏡頭設定與輸出',
    alt:'第一次安裝鏡頭元件後重新檢查，按開始輸出，再從攝影機清單選名稱以 Belka Avatar Cam 開頭的鏡頭。',
    steps:[
      '第一次使用請按「安裝鏡頭元件」，依 Windows 提示完成設定後按「重新檢查」。已設定可直接使用。',
      '確認預覽後按「開始輸出」，在接收端選擇 Belka Avatar Cam 鏡頭。要結束時回到主視窗按「停止輸出」。'
    ]
  },
  remote:{
    title:'人物遙控',
    alt:'小窗的三種模式分別控制頭部與視線、身體姿勢和鏡頭取景。',
    steps:[
      '在「頭部與視線」拖曳方向示意。勾選「眼睛跟著轉頭」可讓目光跟著移動。',
      '在「身體姿勢」向上拖可微前傾，向兩邊拖可微傾。想固定姿勢，先勾選「放開後保持姿勢」。',
      '「全部回正」調整人物姿勢。「鏡頭取景」的「回到原構圖」只移動取景框。'
    ]
  }
};

export function installIllustratedHelp() {
  for (const node of document.querySelectorAll<HTMLElement>('[data-guide]')) {
    const key=node.dataset.guide as keyof typeof guides;
    const guide=guides[key];
    const block=document.createElement('details'), summary=document.createElement('summary');
    const picture=document.createElement('img'), steps=document.createElement('ol');
    block.className='picture-guide';
    summary.textContent='查看圖解 · '+guide.title;
    picture.alt=guide.alt;
    picture.loading='lazy';
    picture.src='guide-'+(key==='remote'?'windows':key)+'.svg';
    for (const step of guide.steps) {
      const item=document.createElement('li');
      item.textContent=step;
      steps.append(item);
    }
    block.append(summary,picture,steps);
    node.replaceChildren(block);
  }
}
