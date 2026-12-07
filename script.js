const GAS_URL = "https://pro46l4wrvsvgoa7f5mkqwjgnm0fpgwr.lambda-url.ap-northeast-1.on.aws/"; // ★テスト環境の場合はテスト用URLに変更
let globalData = null;
let pendingUndoPayload = null;
let retryCount = 0;
let undoTimer = null; // ★ 自動非表示タイマー用
let currentMemoTargetNo = null;
let editingMemoId = null;

// 音声録音管理用変数
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

// 直前の録音音声データ保持（やり直し用）
let lastRecordedAudio = null;

// 画面スリープ防止（Wake Lock）用変数
let wakeLock = null;

// プレビュー・下書き保存用変数
let pendingTargetNo = null;
let draftSummary = null;

// デフォルトアバター画像
const DEFAULT_AVATAR = "https://api.dicebear.com/7.x/bottts/svg?seed=";

// クレド（MIND 01〜09）のデータ
const CREDO_DATA = [
  { no: "01", title: "見た目と印象は中身を語る。", text: "明るく元気にあいさつする人は、みんなから愛される。<br>明るく元気に笑って泣いて怒る人も、みんなから愛される。<br>感謝の気持ちを声にすると、やまびこになって返ってくる。<br>礼儀とマナーを身につけると、不思議と心もキレイになる。" },
  { no: "02", title: "お客様の心を理解する心。", text: "お客様に嘘をつく人は、家族や友人にも嘘をつく。<br>お客様と誠実に向き合う人は、すべての人と誠実に向き合う。<br>お客様の気持ちになって考えることは、自分の心の中を覗いてみることに等しい。" },
  { no: "03", title: "基本に戻る素直さと勇気。", text: "難しいことができるよりも、当たり前のことをきちんと当たり前にできる方が難しい。<br>超えられない壁は、もう一度原点に立ち返って見つめることで、超えられる壁になる。" },
  { no: "04", title: "仕事を楽しむことの喜びと幸せ。", text: "楽しい仕事を探す人は、仕事を楽しめない。<br>辛さや苦しみを乗り越える喜びを知っている人は、仕事を楽しめる。<br>自分が幸せでない人は、人を幸せにはできない。" },
  { no: "05", title: "努力は成長となって報われる", text: "もう限界だと心が折れたとき、もう一歩だけ踏み出す強さがあれば、人は常に成長し続けることができる。<br>「昔は良かった」と言う人は、自分の人生を自ら否定している。<br>努力しない人は過去を振り返り、自分を磨き続ける人は未来を思う。" },
  { no: "06", title: "誇りを持てる仕事に出会えた奇跡。", text: "お客様に「ありがとう」と言われる仕事は、世の中にそれほど多くない。<br>いろんな人生と関わる仕事は、大きな責任と覚悟をともなう。<br>いろんな人生と関わる仕事だから、大きな喜びと満足があるし、自分の人生も豊かにしてくれる。" },
  { no: "07", title: "「住まい」のもっと先にある感動を。", text: "「ここまでやってくれるのか」と思われる人は、「住まい」というモノを売っているのではなく、「住まい」を超えたいろんなコトを売っている。" },
  { no: "08", title: "競い合いながら助け合える仲間がいる。", text: "競い合いながら一緒に成長できる仲間は、困難にぶつかったとき一緒に乗り越えられる仲間であり、人生のかけがえのない財産になる。" },
  { no: "09", title: "自分を叶えるための最高の場所。", text: "一度しかない人生でどんな自分を叶えるか。<br>自分を自立させ、成長させていくことは、自分がこの世界にとってかけがえのない存在として素敵に生きていることの証しに他ならない。" }
];

function getAvatarUrl(item) {
  if (item && item.avatarUrl && item.avatarUrl.trim() !== "") {
    return item.avatarUrl;
  }
  return DEFAULT_AVATAR + encodeURIComponent(item ? item.name : "user");
}

/* --- 画像ファイルのクッキリ高画質＆正方形トリミング処理 --- */
function resizeImageFile(file, targetSize = 400) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');

        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;

        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
        resolve(dataUrl);
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
}

/* --- 画面スリープ防止（Wake Lock API）機能 --- */
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      console.log('画面スリープ防止（Wake Lock）が有効化されました');
    }
  } catch (err) {
    console.error(`Wake Lock エラー: ${err.name}, ${err.message}`);
  }
}

function releaseWakeLock() {
  if (wakeLock !== null) {
    wakeLock.release()
      .then(() => {
        wakeLock = null;
        console.log('画面スリープ防止（Wake Lock）を解除しました');
      })
      .catch(err => {
        console.error(`Wake Lock 解除エラー: ${err.message}`);
      });
  }
}

function getTodayFormattedString() {
  const now = new Date();
  const jstNow = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Tokyo" }));
  const year = jstNow.getFullYear();
  const month = jstNow.getMonth() + 1;
  const date = jstNow.getDate();
  const dayOfWeek = ["日", "月", "火", "水", "木", "金", "土"][jstNow.getDay()];
  return `${year}年${month}月${date}日(${dayOfWeek})`;
}

// 今日の日本時間日付文字列（YYYY-MM-DD）を取得
function getTodayIsoDateString() {
  const now = new Date();
  const jstNow = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Tokyo" }));
  const year = jstNow.getFullYear();
  const month = String(jstNow.getMonth() + 1).padStart(2, '0');
  const date = String(jstNow.getDate()).padStart(2, '0');
  return `${year}-${month}-${date}`;
}

// 履歴の日付（"YYYY-MM-DD" または旧形式 "M/D"）が今日（日本時間）かどうか
function isTodayHistoryDate(dateStr) {
  const todayIso = getTodayIsoDateString();
  const s = String(dateStr).trim();
  if (s === todayIso) return true;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (m) {
    const [, , todayMonth, todayDate] = todayIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return Number(m[1]) === Number(todayMonth) && Number(m[2]) === Number(todayDate);
  }
  return false;
}

// 履歴の日付を "YYYY-MM-DD" に変換（旧形式 "M/D" は今日以前で直近の年とみなす）
function toIsoHistoryDate(dateStr) {
  const s = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (!m) return null;
  const todayIso = getTodayIsoDateString();
  let year = Number(todayIso.slice(0, 4));
  const mmdd = `${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
  if (`${year}-${mmdd}` > todayIso) year -= 1;
  return `${year}-${mmdd}`;
}

// onclick="func('...')" に文字列を埋め込むときのエスケープ（JS文字列 → HTML属性の順）
function jsArg(str) {
  return escapeHtml(escapeJsString(str));
}

function findMember(no, data = globalData) {
  return data?.list?.find(m => Number(m.no) === Number(no)) || null;
}

async function fetchDutyData() {
  try {
    const response = await fetch(GAS_URL, { redirect: "follow" });
    
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error("HTML応答エラー（リトライ処理へ）");
    }

    globalData = data;
    retryCount = 0;
    renderUI(data);
    renderEditList(data);
    loadSavedDraft();
    checkRetryAudioData(); // 一時保存された録音のやり直しボタンチェック

  } catch (error) {
    console.warn("データ通信失敗。再試行します:", error);
    
    if (retryCount < 3) {
      retryCount++;
      setTimeout(fetchDutyData, 1000);
    } else {
      document.getElementById('app').innerHTML = `
        <div class="loading" style="color: #dc3545;">
          データの通信に失敗しました。<br>
          <button class="btn btn-add" style="margin-top:12px;" onclick="retryFetch()">再読み込み</button>
        </div>`;
    }
  }
}

function retryFetch() {
  retryCount = 0;
  document.getElementById('app').innerHTML = '<div class="loading">データを読み込み中...</div>';
  fetchDutyData();
}

function renderUI(data) {
  const app = document.getElementById('app');
  
  if (!data.list || data.list.length === 0) {
    app.innerHTML = '<div class="loading">メンバーが登録されていません</div>';
    return;
  }

  const todayStr = getTodayFormattedString();
  const nextAvatar = getAvatarUrl(data.next);

  let html = `
    <div class="next-card">
      <div class="today-date">📅 ${todayStr}</div>
      <div class="label">次の当番予定</div>
      <div class="next-avatar-wrapper">
        <img src="${escapeHtml(nextAvatar)}" alt="${escapeHtml(data.next.name)}" class="next-avatar-img" onerror="this.src='${DEFAULT_AVATAR}user'">
      </div>
      <div class="name">${escapeHtml(data.next.name)} さん</div>
      <div class="no">No. ${data.next.no}</div>
      <button class="btn btn-main" onclick="submitDuty(${data.next.no}, '${jsArg(data.next.name)}')">本日の朝礼完了</button>
    </div>

    <div class="list-title">次回以降の朝礼順一覧</div>
    <div class="member-list">
  `;

  data.list.forEach((item, index) => {
    const isNext = index === 0;
    let badgeText = "";
    let badgeClass = "normal";

    if (index === 0) {
      badgeText = "本日";
      badgeClass = "today";
    } else if (index === 1) {
      badgeText = "次回";
      badgeClass = "soon";
    } else if (index <= 3) {
      badgeText = `もうすぐ<br>(${index}営業日後)`;
      badgeClass = "soon";
    } else {
      badgeText = `${index}営業日後`;
      badgeClass = "normal";
    }

    const avatarUrl = getAvatarUrl(item);

    html += `
      <div class="member-item ${isNext ? 'is-next' : ''}">
        <div class="member-info">
          <span class="member-no">No.${item.no}</span>
          <img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(item.name)}" class="member-avatar" onerror="this.src='${DEFAULT_AVATAR}user'">
          <span class="member-name">${escapeHtml(item.name)}</span>
        </div>
        <div class="member-actions">
          <span class="turn-badge ${badgeClass}">${badgeText}</span>
          <button class="btn btn-small" onclick="submitDuty(${item.no}, '${jsArg(item.name)}')">完了</button>
        </div>
      </div>
    `;
  });

  html += `</div>`;
  app.innerHTML = html;
}

function renderEditList(data, filterKeyword = "") {
  const container = document.getElementById('editMemberList');
  if (!data || !data.list || data.list.length === 0) {
    container.innerHTML = '<div style="padding:12px;text-align:center;color:#888;">メンバーはいません</div>';
    return;
  }

  let sortedList = [...data.list].sort((a, b) => a.no - b.no);

  if (filterKeyword.trim() !== "") {
    const kw = filterKeyword.trim().toLowerCase();
    sortedList = sortedList.filter(item => item.name.toLowerCase().includes(kw));
  }

  if (sortedList.length === 0) {
    container.innerHTML = '<div style="padding:12px;text-align:center;color:#888;">該当するメンバーが見つかりません</div>';
    return;
  }

  let html = "";
  sortedList.forEach(item => {
    const avatarUrl = getAvatarUrl(item);
    html += `
      <div class="edit-member-item">
        <div class="member-info">
          <span class="member-no">No.${item.no}</span>
          <button type="button" class="member-name-clickable" onclick="openMemoModal(${item.no}, '${jsArg(item.name)}')" title="クリックしてメモを開く">
            <img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(item.name)}" class="member-avatar" style="width:22px;height:22px;" onerror="this.src='${DEFAULT_AVATAR}user'">
            ${escapeHtml(item.name)}
          </button>
        </div>
        <div class="edit-controls">
          <button class="btn-step" onclick="openAvatarEditor(${item.no}, '${jsArg(item.name)}')" title="アイコン画像変更">🖼️</button>
          <button class="btn-step btn-step-lg" onclick="decrementDuty(${item.no}, '${jsArg(item.name)}')" title="回数を減らす">-</button>
          <button class="btn-step btn-step-lg" onclick="openDatePicker(${item.no}, '${jsArg(item.name)}')" title="日付を指定して回数を増やす">+</button>
          <button class="btn btn-delete" onclick="deleteMember(${item.no}, '${jsArg(item.name)}')">削除</button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

function openAvatarEditor(no, name) {
  const box = document.getElementById('datePickerContainer');
  // 画像データ（data:URL）は大きいのでボタンに埋め込まず、ここで取得する
  const member = findMember(no);
  const currentUrl = (member && member.avatarUrl) ? String(member.avatarUrl) : '';

  box.className = "date-picker-box";
  box.style.display = "flex";
  box.innerHTML = `
    <label>🖼️ ${escapeHtml(name)} さんのアイコン画像設定:</label>
    <input type="text" id="customAvatarUrl" class="add-input" placeholder="https://... (画像URL)" value="${escapeHtml(currentUrl.startsWith('data:') ? '' : currentUrl)}" style="font-size:0.8rem;">
    <div style="font-size:0.75rem; color:#666;">またはファイルを選択 (.jpg / .png):</div>
    <input type="file" id="customAvatarFile" accept="image/*" style="font-size:0.8rem;">
    <div class="date-picker-actions" style="margin-top:6px;">
      <button class="btn btn-undo" onclick="closeDatePicker()">キャンセル</button>
      <button class="btn btn-add" onclick="submitUpdateAvatar(${no}, '${jsArg(name)}')">画像を更新</button>
    </div>
  `;
}

async function submitUpdateAvatar(no, name) {
  const urlInput = document.getElementById('customAvatarUrl');
  const fileInput = document.getElementById('customAvatarFile');
  
  let finalAvatarUrl = urlInput ? urlInput.value.trim() : "";

  if (fileInput && fileInput.files && fileInput.files[0]) {
    try {
      showRecordStatus('🖼️ 高画質処理中...', 'info');
      finalAvatarUrl = await resizeImageFile(fileInput.files[0]);
    } catch (err) {
      showAlert("画像の読み込みに失敗しました。");
      return;
    }
  }

  closeDatePicker();
  const res = await sendPost({ action: 'updateAvatar', targetNo: no, avatarUrl: finalAvatarUrl });
  if (res && res.success) {
    showRecordStatus(`✅ ${name} さんのアイコン画像を更新しました`, 'success');
    setTimeout(hideRecordStatus, 3000);
  }
}

/* --- ヘッダー録音・確認プレビュー機能 --- */
function toggleHeaderRecording() {
  if (isRecording) {
    stopHeaderRecording();
  } else {
    startHeaderRecording();
  }
}

async function startHeaderRecording() {
  // 二重起動防止
  if (isRecording) return;

  try {
    isRecording = true;
    const btn = document.getElementById('headerRecordBtn');
    btn.classList.add('is-recording');
    btn.textContent = '⏹️ 録音停止';

    const stream = await navigator.mediaDevices.getUserMedia({ 
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      } 
    });
    
    const recorderOptions = {
      audioBitsPerSecond: RECORDING_BITS_PER_SECOND
    };

    if (typeof MediaRecorder.isTypeSupported === 'function') {
      if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
        recorderOptions.mimeType = 'audio/webm;codecs=opus';
      } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
        recorderOptions.mimeType = 'audio/mp4';
      }
    }

    try {
      mediaRecorder = new MediaRecorder(stream, recorderOptions);
    } catch (e) {
      console.warn('指定したオプションでのMediaRecorder生成に失敗したためデフォルト設定で起動します:', e);
      mediaRecorder = new MediaRecorder(stream);
    }

    audioChunks = [];

    mediaRecorder.ondataavailable = event => {
      if (event.data.size > 0) {
        audioChunks.push(event.data);
      }
    };

    mediaRecorder.onstop = async () => {
      releaseWakeLock();
      const audioBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/mp4' });
      await processAudioToPreview(audioBlob);
    };

    mediaRecorder.start();
    await requestWakeLock();

    showRecordStatus(`🔴 朝礼を録音中...（他の操作も可能です）`, 'info');

  } catch (err) {
    isRecording = false;
    const btn = document.getElementById('headerRecordBtn');
    if (btn) {
      btn.classList.remove('is-recording');
      btn.textContent = '🎙️ 朝礼録音';
    }
    hideRecordStatus();
    showAlert('マイクの使用許可が必要です。ブラウザのマイクアクセスを許可してください。');
    console.error('録音エラー:', err);
  }
}

function stopHeaderRecording() {
  // 状態に関わらずUIとフラグを確実にリセット
  isRecording = false;
  releaseWakeLock();
  hideRecordStatus();

  const btn = document.getElementById('headerRecordBtn');
  if (btn) {
    btn.classList.remove('is-recording');
    btn.textContent = '🎙️ 朝礼録音';
  }

  if (mediaRecorder) {
    if (mediaRecorder.state !== "inactive") {
      try {
        mediaRecorder.stop();
      } catch (e) {
        console.warn("mediaRecorder.stop エラー:", e);
      }
      // 全画面ポップアップ（要約中モーダル）を表示
      document.body.classList.add('modal-open');
      const procModal = document.getElementById('processingModal');
      if (procModal) procModal.style.display = 'flex';
    } else if (audioChunks.length > 0) {
      // すでにOS側で停止していた場合でも、録音済みの音声データがあれば要約へ進める
      const audioBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/mp4' });
      document.body.classList.add('modal-open');
      const procModal = document.getElementById('processingModal');
      if (procModal) procModal.style.display = 'flex';
      processAudioToPreview(audioBlob);
    }

    if (mediaRecorder.stream) {
      mediaRecorder.stream.getTracks().forEach(track => track.stop());
    }
  }
}

async function processAudioToPreview(blob) {
  try {
    const reader = new FileReader();
    reader.readAsDataURL(blob);
    reader.onloadend = async () => {
      const base64Data = reader.result.split(',')[1];
      
      let mimeType = blob.type || 'audio/webm';
      if (mimeType.includes('mp4') || mimeType.includes('aac')) {
        mimeType = 'audio/mp4';
      } else if (mimeType.includes('ogg')) {
        mimeType = 'audio/ogg';
      } else {
        mimeType = 'audio/webm';
      }

      // 直前の録音データをやり直し用にローカルストレージへ一時退避
      lastRecordedAudio = { base64Data, mimeType };
      try {
        localStorage.setItem('morning_duty_pending_audio', JSON.stringify(lastRecordedAudio));
      } catch (e) {}

      pendingTargetNo = globalData && globalData.next ? globalData.next.no : null;

      const result = await sendPost({
        action: 'generateAudioSummaryOnly',
        audioBase64: base64Data,
        mimeType: mimeType
      }, { showBusy: false, timeoutMs: getSummaryTimeoutMs(base64Data), silentError: true });

      // 全画面ポップアップを閉じる
      const procModal = document.getElementById('processingModal');
      if (procModal) procModal.style.display = 'none';

      if (result && result.success === true && result.summaryText) {
        clearPendingAudioData();

        populateMemberSelect(globalData && globalData.next ? globalData.next.no : null);

        document.getElementById('previewModalTitle').textContent = `🔍 朝礼メモの確認`;
        document.getElementById('previewTextarea').value = result.summaryText;
        
        document.body.classList.add('modal-open');
        document.getElementById('previewModal').style.display = 'flex';
      } else {
        document.body.classList.remove('modal-open');
        showRetryStatus('❌ 要約生成に失敗しました（通信切断・時間切れ等）。');
      }
    };
  } catch (e) {
    console.error('音声処理失敗:', e);
    const procModal = document.getElementById('processingModal');
    if (procModal) procModal.style.display = 'none';
    document.body.classList.remove('modal-open');
    showRetryStatus('❌ 通信エラーが発生しました。');
  }
}

/* --- 失敗時のやり直し（再要約）処理 --- */
function showRetryStatus(msg) {
  const bar = document.getElementById('recordStatusBar');
  bar.className = 'record-status-bar error';
  bar.style.display = 'block';
  bar.innerHTML = `
    <span>${msg}</span>
    <button class="btn btn-add" style="margin-left:10px; background-color:#d97706; padding:4px 10px; font-size:0.8rem;" onclick="retryGenerateSummary()">🔄 もう一度要約する</button>
  `;
}

async function retryGenerateSummary() {
  let audioData = lastRecordedAudio;
  if (!audioData) {
    try {
      const saved = localStorage.getItem('morning_duty_pending_audio');
      if (saved) audioData = JSON.parse(saved);
    } catch (e) {}
  }

  if (!audioData) {
    showAlert("やり直し可能な録音データが見つかりません。再度録音を行ってください。");
    hideRecordStatus();
    return;
  }

  hideRecordStatus();
  document.body.classList.add('modal-open');
  const procModal = document.getElementById('processingModal');
  if (procModal) procModal.style.display = 'flex';

  const result = await sendPost({
    action: 'generateAudioSummaryOnly',
    audioBase64: audioData.base64Data,
    mimeType: audioData.mimeType
  }, { showBusy: false, timeoutMs: getSummaryTimeoutMs(audioData.base64Data), silentError: true });

  if (procModal) procModal.style.display = 'none';

  if (result && result.success === true && result.summaryText) {
    clearPendingAudioData();
    populateMemberSelect(globalData && globalData.next ? globalData.next.no : null);
    document.getElementById('previewModalTitle').textContent = `🔍 朝礼メモの確認`;
    document.getElementById('previewTextarea').value = result.summaryText;
    document.getElementById('previewModal').style.display = 'flex';
  } else {
    document.body.classList.remove('modal-open');
    showRetryStatus('❌ 要約生成に再度失敗しました。');
  }
}

function checkRetryAudioData() {
  try {
    const saved = localStorage.getItem('morning_duty_pending_audio');
    if (saved) {
      showRetryStatus('⚠ 前回中断された朝礼の録音データが残っています。');
    }
  } catch (e) {}
}

function clearPendingAudioData() {
  lastRecordedAudio = null;
  try {
    localStorage.removeItem('morning_duty_pending_audio');
  } catch (e) {}
}

/* --- 下書き保存・再開・ストレージ永続化制御 --- */
function saveDraft() {
  const finalText = document.getElementById('previewTextarea').value.trim();
  const selectEl = document.getElementById('previewMemberSelect');
  const selectedTargetNo = selectEl ? Number(selectEl.value) : pendingTargetNo;

  if (!finalText) {
    document.body.classList.remove('modal-open');
    document.getElementById('previewModal').style.display = 'none';
    return;
  }

  draftSummary = {
    targetNo: selectedTargetNo,
    text: finalText
  };

  try {
    localStorage.setItem('morning_duty_draft', JSON.stringify(draftSummary));
  } catch (e) {
    console.warn('localStorage 保存失敗:', e);
  }

  document.body.classList.remove('modal-open');
  document.getElementById('previewModal').style.display = 'none';
  showRecordStatus('💾 朝礼メモを下書き保存しました。「下書きを開く」から再開できます。', 'info');
  updateDraftBtnUI();
}

function loadSavedDraft() {
  try {
    const saved = localStorage.getItem('morning_duty_draft');
    if (saved) {
      draftSummary = JSON.parse(saved);
      updateDraftBtnUI();
    }
  } catch (e) {
    console.warn('下書き読み込み失敗:', e);
  }
}

function openDraft() {
  if (!draftSummary) return;

  populateMemberSelect(draftSummary.targetNo);
  document.getElementById('previewTextarea').value = draftSummary.text;
  document.getElementById('previewModalTitle').textContent = `🔍 朝礼メモの確認 (下書き)`;
  
  document.body.classList.add('modal-open');
  document.getElementById('previewModal').style.display = 'flex';
}

function clearDraft() {
  draftSummary = null;
  try {
    localStorage.removeItem('morning_duty_draft');
  } catch (e) {}
  updateDraftBtnUI();
}

function updateDraftBtnUI() {
  const btn = document.getElementById('openDraftBtn');
  if (btn) {
    btn.style.display = draftSummary ? 'inline-block' : 'none';
  }
}

function populateMemberSelect(selectedNo) {
  const selectEl = document.getElementById('previewMemberSelect');
  if (selectEl && globalData && globalData.list) {
    selectEl.innerHTML = '';
    globalData.list.forEach(member => {
      const option = document.createElement('option');
      option.value = member.no;
      option.textContent = `No.${member.no} ${member.name} さん`;
      if (selectedNo !== null && Number(member.no) === Number(selectedNo)) {
        option.selected = true;
      }
      selectEl.appendChild(option);
    });
  }
}

// ★ チャット送信 ＋ 自動完了カウントアップ処理
async function confirmAndSendChat() {
  const finalText = document.getElementById('previewTextarea').value.trim();
  if (!finalText) {
    showAlert("テキスト内容が空です。");
    return;
  }

  const selectEl = document.getElementById('previewMemberSelect');
  const selectedTargetNo = selectEl ? Number(selectEl.value) : pendingTargetNo;

  const member = globalData?.list?.find(m => Number(m.no) === Number(selectedTargetNo));
  const memberName = member ? member.name : "担当者";

  const sendBtn = document.getElementById('sendChatBtn');
  sendBtn.disabled = true;
  sendBtn.textContent = '送信中...';

  const result = await sendPost({
    action: 'sendConfirmedChatMemo',
    targetNo: selectedTargetNo,
    summaryText: finalText
  });

  sendBtn.disabled = false;
  sendBtn.textContent = '📤 Google Chatに送信';
  
  document.body.classList.remove('modal-open');
  document.getElementById('previewModal').style.display = 'none';

  if (result && result.success === true) {
    clearDraft();

    // 重複状況に応じたメッセージ表示
    if (result.alreadyCompleted) {
      showRecordStatus(`✅ Google Chatに送信しました（※${memberName}さんは本日完了済みのため回数維持）`, 'success');
    } else {
      showUndoBar(`✅ 送信完了！ ${memberName} さんの朝礼完了を記録しました`, { action: 'undo', undoType: 'complete', targetNo: selectedTargetNo });
    }
  } else {
    showRecordStatus('❌ 送信に失敗しました。', 'error');
    setTimeout(hideRecordStatus, 5000);
  }
}

async function cancelPreview() {
  if (await showConfirm('この要約（下書き）を完全に削除しますか？', { okText: '削除する', danger: true })) {
    document.body.classList.remove('modal-open');
    document.getElementById('previewModal').style.display = 'none';
    pendingTargetNo = null;
    clearDraft();
    showRecordStatus('要約データを削除しました。', 'info');
    setTimeout(hideRecordStatus, 3000);
  }
}

function showRecordStatus(text, type) {
  const bar = document.getElementById('recordStatusBar');
  bar.className = `record-status-bar ${type}`;
  bar.style.display = 'block';
  bar.textContent = text;
}

function hideRecordStatus() {
  const bar = document.getElementById('recordStatusBar');
  bar.style.display = 'none';
}

/* --- クレドモーダル関連処理 --- */
function renderCredoList() {
  const container = document.getElementById('credoGrid');
  let html = "";
  CREDO_DATA.forEach((item, index) => {
    html += `
      <div class="credo-card" id="credoCard-${index}" onclick="toggleCredoCard(${index})">
        <div class="credo-header">
          <div class="credo-header-left">
            <span class="credo-no">${item.no}</span>
            <span class="credo-title">${item.title}</span>
          </div>
          <span class="credo-arrow">▼</span>
        </div>
        <div class="credo-body">
          ${item.text}
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

function toggleCredoCard(index) {
  const targetCard = document.getElementById(`credoCard-${index}`);
  if (targetCard) {
    targetCard.classList.toggle('active');
  }
}

function openCredoModal() {
  document.body.classList.add('modal-open');
  document.getElementById('credoModal').style.display = 'flex';
  renderCredoList();
}

function closeCredoModal() {
  document.body.classList.remove('modal-open');
  document.getElementById('credoModal').style.display = 'none';
}

function selectRandomCredo() {
  const cards = document.querySelectorAll('.credo-card');
  cards.forEach(c => {
    c.classList.remove('highlight');
    c.classList.remove('active');
  });
  
  const randomIndex = Math.floor(Math.random() * CREDO_DATA.length);
  const targetCard = document.getElementById(`credoCard-${randomIndex}`);
  if (targetCard) {
    targetCard.classList.add('highlight');
    targetCard.classList.add('active');
    targetCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

/* --- メモモーダル制御 --- */
function openMemoModal(no, name) {
  currentMemoTargetNo = no;
  editingMemoId = null;
  
  document.getElementById('settingsModal').style.display = 'none';
  document.getElementById('memoModalTitle').textContent = `📝 ${name} さんのメモ`;
  document.getElementById('memoInput').value = '';
  document.getElementById('saveMemoBtn').textContent = 'メモを追加';

  renderMemoTimeline();
  document.getElementById('memoModal').style.display = 'flex';
}

function closeMemoModal() {
  document.getElementById('memoModal').style.display = 'none';
  currentMemoTargetNo = null;
  editingMemoId = null;
  document.getElementById('settingsModal').style.display = 'flex';
}

function renderMemoTimeline() {
  const timelineEl = document.getElementById('memoTimeline');
  timelineEl.innerHTML = '';

  if (!globalData || !globalData.list) return;
  const member = globalData.list.find(m => Number(m.no) === Number(currentMemoTargetNo));
  if (!member) return;

  let memoList = member.memos ? [...member.memos] : [];
  if (member.memo && member.memo.trim() !== "" && memoList.length === 0) {
    memoList = [{ id: "legacy-1", text: member.memo, date: "以前のメモ" }];
  }

  if (memoList.length === 0) {
    timelineEl.innerHTML = '<p style="color: #a0aec0; font-size: 0.82rem; text-align: center; margin: 20px 0;">メモはまだありません。</p>';
    return;
  }

  memoList.reverse().forEach((memo) => {
    const card = document.createElement('div');
    card.className = 'memo-accordion-card';
    card.id = `memoCard-${memo.id}`;

    const lines = memo.text.split('\n');
    const titlePreview = lines[0].trim() || '無題のメモ';
    const bodyText = lines.slice(1).join('\n').trim();

    let formattedDate = memo.date || '';
    if (formattedDate.includes(' ')) {
      formattedDate = formattedDate.split(' ')[0];
    }

    const bodyHtml = bodyText !== '' 
      ? `<div class="memo-full-text">${escapeHtml(bodyText)}</div>`
      : `<div class="memo-full-text" style="color: #94a3b8; font-style: italic; font-size: 0.8rem;">（詳細テキストなし）</div>`;

    card.innerHTML = `
      <div class="memo-accordion-header" onclick="toggleMemoCard('memoCard-${memo.id}')">
        <div class="memo-title-preview">📌 ${escapeHtml(titlePreview)}</div>
        <div class="memo-date-tag">
          <span>${formattedDate}</span>
          <span class="memo-arrow">▼</span>
        </div>
      </div>
      <div class="memo-accordion-body">
        ${bodyHtml}
        <div class="memo-card-actions">
          <button class="memo-card-btn edit" onclick="startEditMemo('${jsArg(memo.id)}')">編集</button>
          <button class="memo-card-btn delete" onclick="deleteMemoItem('${jsArg(memo.id)}')">削除</button>
        </div>
      </div>
    `;
    timelineEl.appendChild(card);
  });
}

function toggleMemoCard(cardId) {
  const card = document.getElementById(cardId);
  if (card) {
    card.classList.toggle('active');
  }
}

async function saveMemo() {
  if (currentMemoTargetNo === null) return;

  const text = document.getElementById('memoInput').value.trim();
  if (!text) {
    showAlert('メモ内容を入力してください。');
    return;
  }

  const targetNo = currentMemoTargetNo;

  if (editingMemoId !== null) {
    await sendPost({ action: 'editMemo', targetNo: targetNo, memoId: editingMemoId, text: text });
  } else {
    await sendPost({ action: 'addMemo', targetNo: targetNo, text: text });
  }

  document.getElementById('memoInput').value = '';
  editingMemoId = null;
  document.getElementById('saveMemoBtn').textContent = 'メモを追加';

  renderMemoTimeline();
  if (globalData) renderEditList(globalData);
}

function startEditMemo(memoId) {
  // メモ本文はボタンに埋め込まず、表示中のデータから取得する（引用符や改行で壊れないように）
  const member = findMember(currentMemoTargetNo);
  let currentText = '';
  if (member) {
    const memo = (member.memos || []).find(m => String(m.id) === String(memoId));
    if (memo) {
      currentText = memo.text;
    } else if (memoId === 'legacy-1' && member.memo) {
      currentText = member.memo;
    }
  }
  editingMemoId = memoId;
  document.getElementById('memoInput').value = currentText;
  document.getElementById('saveMemoBtn').textContent = '変更を保存';
}

async function deleteMemoItem(memoId) {
  if (!await showConfirm('このメモを削除しますか？', { okText: '削除する', danger: true })) return;

  await sendPost({ action: 'deleteMemo', targetNo: currentMemoTargetNo, memoId: memoId });

  if (editingMemoId === memoId) {
    editingMemoId = null;
    document.getElementById('memoInput').value = '';
    document.getElementById('saveMemoBtn').textContent = 'メモを追加';
  }

  renderMemoTimeline();
  if (globalData) renderEditList(globalData);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeJsString(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$/g, '\\$')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"');
}

/* --- モーダル・日付指定制御 --- */
function openDatePicker(no, name) {
  const box = document.getElementById('datePickerContainer');
  // toISOString() は世界標準時（UTC）のため、日本時間9時前だと前日になる。日本時間の今日を使う
  const todayStr = getTodayIsoDateString();

  box.className = "date-picker-box";
  box.style.display = "flex";
  box.innerHTML = `
    <label>📅 ${escapeHtml(name)} さんの朝礼完了日を選択:</label>
    <input type="date" id="customDutyDate" class="date-picker-input" value="${todayStr}">
    <div class="date-picker-actions">
      <button class="btn btn-undo" onclick="closeDatePicker()">キャンセル</button>
      <button class="btn btn-add" onclick="submitCustomDuty(${no}, '${jsArg(name)}')">完了記録を追加</button>
    </div>
  `;
}

function closeDatePicker() {
  const box = document.getElementById('datePickerContainer');
  box.style.display = "none";
  box.innerHTML = "";
}

async function submitCustomDuty(no, name) {
  const dateVal = document.getElementById('customDutyDate').value;
  if (!dateVal) {
    showAlert("日付を選択してください。");
    return;
  }
  closeDatePicker();
  const res = await sendPost({ action: 'complete', targetNo: no, customDate: dateVal });
  if (res && res.success) {
    showUndoBar(`${name} さんの完了（${dateVal}）を記録しました`, { action: 'undo', undoType: 'complete', targetNo: no });
  }
}

async function decrementDuty(no, name) {
  if (!await showConfirm(`${name} さんの直近の朝礼完了を取り消し（マイナス）しますか？`, { okText: '取り消す' })) return;
  const beforeHistory = [...(findMember(no)?.history || [])];
  const res = await sendPost({ action: 'decrement', targetNo: no });
  if (res && res.success) {
    // 取り消された日付を前後の履歴の差分から特定し、「元に戻す」ではその日付で記録し直す
    const undoPayload = { action: 'complete', targetNo: no };
    const removedDate = findRemovedDate(beforeHistory, findMember(no, res)?.history || []);
    const removedIso = removedDate ? toIsoHistoryDate(removedDate) : null;
    if (removedIso) undoPayload.customDate = removedIso;
    showUndoBar(`${name} さんの回数を1回減らしました`, undoPayload);
  }
}

// before から1件消えた日付を返す（特定できなければ null）
function findRemovedDate(before, after) {
  const rest = [...after];
  for (const d of before) {
    const idx = rest.indexOf(d);
    if (idx === -1) return d;
    rest.splice(idx, 1);
  }
  return null;
}

function filterMemberList() {
  const keyword = document.getElementById('searchMemberInput').value;
  if (globalData) renderEditList(globalData, keyword);
}

function openSettingsModal() {
  document.body.classList.add('modal-open');
  document.getElementById('settingsModal').style.display = 'flex';
  document.getElementById('searchMemberInput').value = '';
  closeDatePicker();
  if (globalData) renderEditList(globalData);
}

function closeSettingsModal() {
  document.body.classList.remove('modal-open');
  document.getElementById('settingsModal').style.display = 'none';
  closeDatePicker();
}

function showUndoBar(text, payload) {
  // すでにタイマーが動いていたらリセット（連続操作時の誤消去防止）
  if (undoTimer) {
    clearTimeout(undoTimer);
  }

  pendingUndoPayload = payload;
  const bar = document.getElementById('undoBar');
  bar.className = "undo-bar";
  bar.style.display = "flex";
  bar.innerHTML = `
    <span>${text}</span>
    <button class="btn btn-undo" onclick="executeUndo()">元に戻す ↩</button>
  `;

  // ★ 10秒（10000ミリ秒）後に自動で非表示にする
  undoTimer = setTimeout(() => {
    hideUndoBar();
  }, 10000);
}

function hideUndoBar() {
  if (undoTimer) {
    clearTimeout(undoTimer);
    undoTimer = null;
  }
  pendingUndoPayload = null;
  const bar = document.getElementById('undoBar');
  bar.style.display = "none";
}

// ★ 手動「完了」ボタン押下時の重複チェック
async function submitDuty(no, name) {
  const member = findMember(no);

  // 新形式 "YYYY-MM-DD" と旧形式 "M/D" の両方で今日の完了を確認する
  if (member && Array.isArray(member.history) && member.history.some(isTodayHistoryDate)) {
    showAlert(`【確認】\n${name} さんは本日すでに完了が記録されています。`);
    return;
  }

  if (!await showConfirm(`${name} さんの朝礼完了を記録しますか？`, { okText: '記録する' })) return;
  
  const res = await sendPost({ action: 'complete', targetNo: no });
  if (res && res.success) {
    if (res.alreadyCompleted) {
      showAlert(`${name} さんは本日すでに完了が記録されています。`);
    } else {
      showUndoBar(`${name} さんの完了を記録しました`, { action: 'undo', undoType: 'complete', targetNo: no });
    }
  }
}

async function addMember() {
  const nameInput = document.getElementById('newMemberName');
  const avatarUrlInput = document.getElementById('newMemberAvatar');
  const avatarFileInput = document.getElementById('newMemberAvatarFile');

  const name = nameInput.value.trim();
  let avatarUrl = avatarUrlInput ? avatarUrlInput.value.trim() : "";

  if (!name) {
    showAlert("名前を入力してください。");
    return;
  }

  if (avatarFileInput && avatarFileInput.files && avatarFileInput.files[0]) {
    try {
      showRecordStatus('🖼️ 高画質処理中...', 'info');
      avatarUrl = await resizeImageFile(avatarFileInput.files[0]);
    } catch (err) {
      showAlert("画像の読み込みに失敗しました。");
      return;
    }
  }

  if (!await showConfirm(`${name} さんを新規追加しますか？`, { okText: '追加する' })) return;

  const res = await sendPost({ action: 'add', name: name, avatarUrl: avatarUrl });
  if (res && res.success) {
    nameInput.value = '';
    if (avatarUrlInput) avatarUrlInput.value = '';
    if (avatarFileInput) avatarFileInput.value = '';
    hideUndoBar();
  }
}

async function deleteMember(no, name) {
  if (!await showConfirm(`本当に ${name} さん（No.${no}）を削除しますか？`, { okText: '削除する', danger: true })) return;
  
  const res = await sendPost({ action: 'delete', targetNo: no });
  if (res && res.success) {
    showUndoBar(`${name} さんを削除しました`, { 
      action: 'undo', 
      undoType: 'delete', 
      targetNo: no, 
      name: name,
      savedDates: res.savedDates || []
    });
  }
}

async function executeUndo() {
  if (!pendingUndoPayload) return;
  const payload = pendingUndoPayload;
  hideUndoBar();
  await sendPost(payload);
}

/* --- アプリ内ダイアログ（ブラウザ標準の confirm / alert の代わり） --- */
let dialogQueue = Promise.resolve();

// 1つずつ順番に表示する。戻り値: OK なら true、キャンセルなら false
function openAppDialog({ message, okText = 'OK', cancelText = null, danger = false }) {
  const run = () => new Promise(resolve => {
    const overlay = document.getElementById('appDialog');
    const msgEl = document.getElementById('appDialogMessage');
    const okBtn = document.getElementById('appDialogOk');
    const cancelBtn = document.getElementById('appDialogCancel');

    msgEl.textContent = message;
    okBtn.textContent = okText;
    okBtn.classList.toggle('danger', danger);
    cancelBtn.style.display = cancelText ? '' : 'none';
    cancelBtn.textContent = cancelText || '';

    const close = (result) => {
      overlay.style.display = 'none';
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      overlay.onclick = null;
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      // Enter は今選ばれているボタンを押す（削除など危険な操作はキャンセルが選ばれた状態で開く）
    };

    okBtn.onclick = () => close(true);
    cancelBtn.onclick = () => close(false);
    // 背景タップは「キャンセル」扱い（お知らせのみのときは閉じるだけ）
    overlay.onclick = (e) => { if (e.target === overlay) close(!cancelText); };
    document.addEventListener('keydown', onKey);

    overlay.style.display = 'flex';
    // 削除など危険な操作は、うっかり確定しないようキャンセル側を選んだ状態で開く
    (danger && cancelText ? cancelBtn : okBtn).focus();
  });
  const p = dialogQueue.then(run);
  dialogQueue = p.catch(() => {});
  return p;
}

function showConfirm(message, { okText = 'OK', cancelText = 'キャンセル', danger = false } = {}) {
  return openAppDialog({ message, okText, cancelText, danger });
}

function showAlert(message) {
  return openAppDialog({ message, okText: 'OK' });
}

/* --- 通信中表示（二度押し防止） --- */
const BUSY_STATUS_TEXT = '⏳ 送信中...';
let activePostCount = 0;

function setBusy(busy) {
  document.body.classList.toggle('is-busy', busy);
  const bar = document.getElementById('recordStatusBar');
  if (busy) {
    showRecordStatus(BUSY_STATUS_TEXT, 'info');
  } else if (bar && bar.textContent === BUSY_STATUS_TEXT) {
    // 録音中なら録音中の表示に戻す。それ以外は送信中表示だけを消す
    if (isRecording) {
      showRecordStatus(`🔴 朝礼を録音中...（他の操作も可能です）`, 'info');
    } else {
      hideRecordStatus();
    }
  }
}

// AI要約の待ち時間の上限（これを過ぎたら打ち切って「もう一度要約する」を出す）
// 録音が長いほど要約に時間がかかるため、録音の長さに応じて延ばす
//   基本60秒 ＋ 録音1分あたり30秒（最大10分）。例：5分の録音 → 3分30秒まで待つ
const SUMMARY_TIMEOUT_BASE_MS = 60000;
const SUMMARY_TIMEOUT_PER_MIN_MS = 30000;
const SUMMARY_TIMEOUT_MAX_MS = 600000;
const RECORDING_BITS_PER_SECOND = 32000;

function getSummaryTimeoutMs(base64Data) {
  // base64 の文字数から音声の長さ（分）を見積もる（実際の音質が高い端末では長めに見積もられ、待ち時間も長くなる）
  const bytes = (base64Data ? base64Data.length : 0) * 3 / 4;
  const minutes = (bytes * 8 / RECORDING_BITS_PER_SECOND) / 60;
  return Math.min(SUMMARY_TIMEOUT_BASE_MS + Math.ceil(minutes) * SUMMARY_TIMEOUT_PER_MIN_MS, SUMMARY_TIMEOUT_MAX_MS);
}

// options.showBusy: false のときは送信中表示を出さない（AI要約中モーダルなど専用の表示がある場合）
// options.timeoutMs: 指定するとその時間で通信を打ち切る
// options.silentError: true のときは通信エラーのお知らせを出さない（呼び出し側で表示する場合）
async function sendPost(payload, options = {}) {
  const showBusy = options.showBusy !== false;
  activePostCount++;
  if (showBusy) setBusy(true);

  const controller = options.timeoutMs ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), options.timeoutMs) : null;

  try {
    const response = await fetch(GAS_URL, {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    });

    const result = await response.json();

    // メンバー一覧を含む応答のときだけ画面を更新する
    // （エラー応答や要約だけの応答で一覧が「メンバーが登録されていません」に消えないように）
    if (result && Array.isArray(result.list)) {
      globalData = result;
      renderUI(result);
      renderEditList(result);
    }

    if (!result || result.success === false) {
      console.warn('サーバーが失敗を返しました:', result);
      if (showBusy) {
        showRecordStatus('❌ 処理に失敗しました。時間をおいてもう一度お試しください。', 'error');
        setTimeout(hideRecordStatus, 5000);
      }
    }
    return result;

  } catch (error) {
    console.error(error);
    if (!options.silentError) showAlert("処理中にエラーが発生しました。");
    fetchDutyData();
    return null;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    activePostCount--;
    if (activePostCount === 0) setBusy(false);
  }
}

fetchDutyData();

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") {
    if (isRecording) {
      if (mediaRecorder && mediaRecorder.state === "inactive") {
        console.warn("スリープ復帰を検知: 録音ストリームが停止していたためリセットします。");
        isRecording = false;
        releaseWakeLock();
        const btn = document.getElementById('headerRecordBtn');
        if (btn) {
          btn.classList.remove('is-recording');
          btn.textContent = '🎙️ 朝礼録音';
        }
        showRecordStatus('⚠️ 画面スリープにより録音が中断されました。再度録音を行ってください。', 'error');
        setTimeout(hideRecordStatus, 5000);
      } else {
        await requestWakeLock();
      }
    }
  }
});

// ★ タイトルロゴ（h1）またはヘッダー左エリアタップでページ全体をリロード
document.addEventListener("DOMContentLoaded", () => {
  const headerLeft = document.querySelector(".header-left");
  if (headerLeft) {
    headerLeft.style.cursor = "pointer";
    headerLeft.addEventListener("click", () => {
      // 録音中にページを再読み込みすると録音が消えるため、データの読み直しだけにする
      if (isRecording) {
        fetchDutyData();
        return;
      }
      location.reload();
    });
  }
});

// ★ 画面回転（横→縦）時に、回転前の元のスクロール位置を維持する
let savedScrollY = 0;
window.addEventListener("scroll", () => {
  savedScrollY = window.scrollY;
}, { passive: true });

window.addEventListener("orientationchange", () => {
  const targetY = savedScrollY;
  setTimeout(() => {
    window.scrollTo(0, targetY);
  }, 150);
});
