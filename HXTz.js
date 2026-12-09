/* =============================================================
   寒 × 婷｜互動邏輯
   初學者修改指南：
   - 想改「拉桿偏向哪一頁」：搜尋 LEFT_THRESHOLD / RIGHT_THRESHOLD。
   - 想改「現實要按幾次才能解除自殺鎖定」：修改 REALITY_RELEASE_CLICKS。
   - 想改滑桿混色：修改 interpolateHeartColor() 裡的三個顏色。
   - 想改 Z 旋轉的模糊程度：修改 MAX_BLUR 與 white-wash 的計算。
   - 想改頁面跳轉規則：搜尋 goToPage()、handlePastChoice()。/handlePastChoice 的意思是從過去頁面選擇後的結果
   ============================================================= */

(() => {
  'use strict';

  // ==================== 可自行修改的互動參數 ====================
  const LEFT_THRESHOLD = 35;           // 低於此值：偏向寒／過去
  const RIGHT_THRESHOLD = 65;          // 高於此值：偏向婷／未來
  const REALITY_RELEASE_CLICKS = 19;     // 自殺鎖定時，連續點「現實」幾次可解除
  const MAX_ROTATION = 720;             // Z 累積旋轉到幾度時，畫面完全泛白
  const MAX_BLUR = 4;                  // 首頁最大模糊 px

  // 三個色彩節點：slider = 0、50、100 時所對應的愛心顏色。
  const HEART_BLUE = '#91c6e9';
  const HEART_PURPLE = '#a887d2';
  const HEART_RED = '#d77b94';
  const HEART_INITIAL = '#b9bac2';      // 初始愛心灰色

  const $ = (selector, root = document) => root.querySelector(selector); //選擇器
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]; //選擇器們

  const elements = { //$的意思是id的單選，$$是class的複選
    homeView: $('#homeView'), //首頁
    pastView: $('#pastView'), //過去頁面
    futureView: $('#futureView'), //未來頁面
    nowView: $('#nowView'), //現在頁面
    coldCard: $('#coldCard'), //寒的區塊
    warmCard: $('#warmCard'), //婷的區塊
    goPastButton: $('#goPastButton'), //前往過去的按鍵
    goFutureButton: $('#goFutureButton'), //前往未來的按鍵
    heartButton: $('#heartButton'), //愛心按鈕
    heartPalette: $('#heartPalette'), //愛心顏色面板
    closePaletteButton: $('#closePaletteButton'), //關閉愛心顏色面板的按鈕
    customColor: $('#customColor'), //自訂顏色
    balanceSlider: $('#balanceSlider'), //拉桿
    sliderMessage: $('#sliderMessage'), //拉桿訊息
    rotationReadout: $('#rotationReadout'), //旋轉讀數
    heartStage: $('#heartStage'), //愛心舞台
    zBack: $('#zBack'), //Z的背面
    zFront: $('#zFront'), //Z的前面
    whiteWash: $('#whiteWash'), //白幕
    pastChoices: $$('.past-choice'), //過去頁面單選選項
    pastStatus: $('#pastStatus'), //過去頁面單選狀態
    realityHelper: $('#realityHelper'), //現實提示
    futureOptionTexts: $$('.future-option__text'), //未來頁面選項文字
    futureOptionChecks: $$('.future-option__check'), //未來頁面選項勾選
    nowWatermark: $('#nowWatermark'), //現在頁面浮水印
    nowInputWrap: $('#nowInputWrap'), //現在頁面輸入框外框
    nowInput: $('#nowInput'), //現在頁面輸入框
    nowReturnButton: $('#nowReturnButton'), //現在頁面返回按鈕
    toast: $('#toast'), //提示框
  };

  // ==================== 集中管理狀態 ====================
  const state = {
    page: 'home', //目前頁面
    slider: 50, //拉桿位置
    heartColor: HEART_INITIAL, //愛心顏色
    paletteOpen: false, //愛心顏色面板是否打開
    rotation: 0, // 初始保持首頁模糊
    pastChoice: null, //過去頁面單選選項
    // pastMode: 'normal' | 'network-locked' | 'suicide-locked' | 'free'
    pastMode: 'normal', //過去頁面單選模式
    realityClickCount: 0, //現實點擊次數
    nowCommittedText: '', //現在頁面輸入文字
  };

  let sliderGesture = null; //拉桿拖曳
  let zDrag = null; //Z拖曳
  let toastTimer = null; //提示框計時器

  // ==================== 一般小工具 ====================
  function clamp(value, min, max) { //將數值限制在特定範圍內
    return Math.min(max, Math.max(min, value));
  }

  function hexToRgb(hex) { //將十六進位顏色轉換為 RGB
    const clean = hex.replace('#', '');
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }

  function mixHex(firstHex, secondHex, amount) { //混合兩種十六進位顏色
    const a = hexToRgb(firstHex);
    const b = hexToRgb(secondHex);
    const mix = (x, y) => Math.round(x + (y - x) * amount).toString(16).padStart(2, '0');
    return `#${mix(a.r, b.r)}${mix(a.g, b.g)}${mix(a.b, b.b)}`;
  }

  // 讓拉桿 0 → 藍、50 → 紫、100 → 紅，兩段分開做線性混色。
  function interpolateHeartColor(value) {
    if (value <= 50) return mixHex(HEART_BLUE, HEART_PURPLE, value / 50);
    return mixHex(HEART_PURPLE, HEART_RED, (value - 50) / 50);
  }

  // 將自訂顏色的色相粗略映射到「偏藍 0～偏紅 100」。
  // 這只是互動方向的估算，不是嚴格的色彩科學轉換。
  function colorToSliderValue(hex) { //將自訂顏色的色相粗略映射到「偏藍 0～偏紅 100」。
    const { r, g, b } = hexToRgb(hex); //將十六進位顏色轉換為 RGB
    const max = Math.max(r, g, b) / 255; //找出 RGB 最大值
    const min = Math.min(r, g, b) / 255; //找出 RGB 最小值
    const delta = max - min; //計算 RGB 最大值和最小值的差距
    let hue = 0; //設定色相為 0

    if (delta !== 0) { //如果RGB最大值和最小值不相等
      if (max === r / 255) hue = 60 * (((g - b) / 255 / delta) % 6); //如果RGB最大值是R
      else if (max === g / 255) hue = 60 * (((b - r) / 255 / delta) + 2); //如果RGB最大值是G
      else hue = 60 * (((r - g) / 255 / delta) + 4); //如果RGB最大值是B
    }
    if (hue < 0) hue += 360; //如果色相小於0，則加上360

    // hue 200° 約落在冰藍、270° 約落在紫、340° 約落在紅粉。
    const journey = (hue - 200 + 360) % 360; //將色相轉換為 0-140 範圍
    return Math.round(clamp((journey / 140) * 100, 0, 100)); //將 0-140 範圍轉換為 0-100 範圍
  }

  function showToast(message) { //顯示提示框
    elements.toast.textContent = message; //設定提示框文字
    elements.toast.hidden = false; //顯示提示框
    window.clearTimeout(toastTimer); //清除計時器
    toastTimer = window.setTimeout(() => { elements.toast.hidden = true; }, 2500); //2.5秒後隱藏提示框
  }

  // ==================== 首頁：滑桿、心色、兩端狀態 ====================
  function updateAmbientBackground(value) { //更新背景顏色
    // 一端顏色會變濃，另一端會變淡；中間時兩色疊起來接近柔和紫粉。
    const ratio = value / 100; //將滑桿數值轉換為 0-1 比例
    const coldAlpha = 0.055 + (1 - ratio) * 0.31; //寒色透明度
    const warmAlpha = 0.055 + ratio * 0.31; //暖色透明度
    document.documentElement.style.setProperty('--cold-alpha', coldAlpha.toFixed(3)); //設定寒色透明度
    document.documentElement.style.setProperty('--warm-alpha', warmAlpha.toFixed(3)); //設定暖色透明度
  }

  function updateSideCards(value) { //更新兩側狀態
    const leaningCold = value < LEFT_THRESHOLD; //偏向寒
    const leaningWarm = value > RIGHT_THRESHOLD; //偏向婷
    const neutral = !leaningCold && !leaningWarm; //中間

    elements.coldCard.classList.toggle('is-active', leaningCold); //寒被激活
    elements.warmCard.classList.toggle('is-active', leaningWarm); //婷被激活
    elements.coldCard.classList.toggle('is-blocked', leaningWarm); //寒被鎖定
    elements.warmCard.classList.toggle('is-blocked', leaningCold); //婷被鎖定
    elements.goPastButton.hidden = !leaningCold; //顯示前往過去
    elements.goFutureButton.hidden = !leaningWarm; //顯示前往未來

    if (leaningCold) { //如果偏向寒
      elements.sliderMessage.textContent = '心正偏向寒。婷暫時退到一旁；點「前往過去」繼續。';
    } else if (leaningWarm) { //如果偏向婷
      elements.sliderMessage.textContent = '心正偏向婷。寒暫時退到一旁；點「前往未來」繼續。';
    } else if (neutral) { //如果中間
      elements.sliderMessage.textContent = '心暫時停在中間。拖動拉桿，選擇靠近哪一端。';
    }

    elements.balanceSlider.style.setProperty('--thumb-color', state.heartColor); //設定滑桿顏色
  }

  function updateHomeHeartTheme() {
    // 當前愛心不是初始灰時，將首頁點擊愛心顏色與中間愛心即時同步
    const activeColor = state.heartColor === HEART_INITIAL ? '#a887d2' : state.heartColor;
    document.documentElement.style.setProperty('--home-heart-color', activeColor);
    document.documentElement.style.setProperty('--home-heart-glow', `${activeColor}dd`);
  }

  function setSlider(value, { keepHeartColor = false } = {}) { //設定滑桿
    state.slider = clamp(Number(value), 0, 100); //限制數值在 0-100 之間
    elements.balanceSlider.value = String(state.slider); //設定滑桿數值
    if (!keepHeartColor) state.heartColor = interpolateHeartColor(state.slider); //沒有保持愛心顏色，則變更愛心顏色
    elements.heartButton.style.color = state.heartColor; //設定愛心顏色
    updateAmbientBackground(state.slider); //更新背景顏色
    updateSideCards(state.slider); //更新兩側狀態
    updateHomeHeartTheme(); //同步首頁愛心點擊光效
  }

  function closePalette() { //關閉愛心顏色面板
    state.paletteOpen = false; //關閉愛心顏色面板
    elements.heartPalette.hidden = true; //隱藏愛心顏色面板
    elements.heartButton.setAttribute('aria-expanded', 'false'); //設定愛心按鈕狀態
  }

  function togglePalette() { //切換愛心顏色面板
    state.paletteOpen = !state.paletteOpen; //切換愛心顏色面板
    elements.heartPalette.hidden = !state.paletteOpen; //切換愛心顏色面板
    elements.heartButton.setAttribute('aria-expanded', String(state.paletteOpen)); //設定愛心按鈕狀態
  }

  function chooseHeartColor(color, sliderValue, shouldGoNow = false) { //選擇愛心顏色
    state.heartColor = color; //設定愛心顏色
    setSlider(sliderValue, { keepHeartColor: true }); //設定滑桿
    elements.heartButton.style.color = color; //設定愛心顏色
    updateHomeHeartTheme(); //同步首頁愛心點擊光效
    closePalette(); //關閉愛心顏色面板

    if (shouldGoNow) { //到現在頁面
      goToPage('now'); //紫色是「現在」的快捷入口；不必先把滑桿拖到某個位置。
      return;
    }
    // showToast('心的顏色已更新；拉桿也跟著調整了偏向。'); //顯示提示
  }

  // ==================== Z：拖曳角度、模糊與白霧 ====================
  function getZCenter() { //獲取Z中心位置
    const rect = elements.heartStage.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  function pointerAngle(event) { //獲取滑鼠角度
    const center = getZCenter();
    return Math.atan2(event.clientY - center.y, event.clientX - center.x) * 180 / Math.PI;
  }

  function wrapAngleDelta(delta) { //限制旋轉範圍
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    return delta;
  }

  function updateRotationVisuals() {
    const progress = clamp(Math.abs(state.rotation - 720) / MAX_ROTATION, 0, 1);

    // 改用平方曲線，讓前期不要太早模糊
    const blurPx = Math.pow(progress, 2) * MAX_BLUR;

    elements.zBack.style.transform = `rotate(${state.rotation}deg)`;
    elements.zBack.style.opacity = String(0.48 * (1 - progress));
    elements.homeView.style.filter = blurPx > 0.05 ? `blur(${blurPx.toFixed(2)}px)` : 'none';
    elements.homeView.style.pointerEvents = progress >= 0.985 ? 'none' : 'auto';

    // 轉到底（>= 0.985）時畫面 100% 純白覆蓋
    // 反向旋轉離開全白時，按 Math.pow(progress, 2.5) 平滑淡出白霧
    const washOpacity = progress >= 0.985 ? 1 : Math.pow(progress, 2.5) * 0.985;
    elements.whiteWash.style.opacity = String(washOpacity);

    const rect = elements.heartStage.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      elements.zFront.style.left = `${rect.left + rect.width / 2}px`;
      elements.zFront.style.top = `${rect.top + rect.height / 2}px`;
    } else {
      elements.zFront.style.left = '50%';
      elements.zFront.style.top = '50%';
    }
    elements.zFront.style.transform = `translate(-50%, -50%) rotate(${state.rotation}deg)`;
    elements.zFront.style.opacity = String(Math.pow(progress, 1.45));
    elements.zFront.classList.toggle('is-active', state.page === 'home' && progress > 0.22);
    elements.zFront.style.pointerEvents = (state.page === 'home' && progress > 0.22) ? 'auto' : 'none';

    if (progress < 0.03) elements.rotationReadout.textContent = '視野清晰';
    else if (progress < 0.55) elements.rotationReadout.textContent = `失焦 ${Math.round(progress * 100)}%`;
    else elements.rotationReadout.textContent = '意識模糊'; //其實根本看不到
  }

  function startZDrag(event) { //拖曳Z轉動
    if (state.page !== 'home') return;
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    zDrag = { pointerId: event.pointerId, lastAngle: pointerAngle(event) };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch (_) { /* 某些觸控瀏覽器可能不支援 */ }
  }

  function moveZDrag(event) { //拖曳Z轉動
    if (!zDrag || (event.pointerId !== undefined && event.pointerId !== zDrag.pointerId)) return;
    if (event.cancelable) event.preventDefault();
    const angle = pointerAngle(event);
    const delta = wrapAngleDelta(angle - zDrag.lastAngle);
    zDrag.lastAngle = angle;
    state.rotation = clamp(state.rotation + delta, 720 - MAX_ROTATION, 720 + MAX_ROTATION);
    updateRotationVisuals();
  }

  function endZDrag(event) { //拖曳Z轉動
    if (!zDrag) return;
    if (event && event.pointerId !== undefined && event.pointerId !== zDrag.pointerId) return;
    zDrag = null;
  }

  // ==================== 過去頁面：特殊單選規則 ====================
  function renderPastChoices() { //呈現過去頁面單選選項
    elements.pastChoices.forEach((button) => { //針對過去頁面單選選項
      const choice = button.dataset.choice; //獲取單選選項
      const selected = state.pastChoice === choice; //檢查單選選項是否已選擇
      const locked = state.pastMode === 'network-locked' || state.pastMode === 'suicide-locked'; //檢查單選選項是否已鎖定
      const allowedDuringSuicideLock = state.pastMode === 'suicide-locked' && choice === 'reality'; //檢查單選選項是否允許在自殺鎖定狀態下選擇
      const disabledByLock = locked && !allowedDuringSuicideLock; //檢查單選選項是否因鎖定而被禁用

      button.classList.toggle('is-selected', selected); //設定單選選項
      button.classList.toggle('is-disabled', disabledByLock); //設定單選選項
      button.setAttribute('aria-checked', String(selected)); //設定單選選項 
      button.setAttribute('aria-disabled', String(disabledByLock)); //設定單選選項
    });

    const realityButton = $('[data-choice="reality"]', $('#pastChoiceList')); //獲取單選選項
    if (state.pastMode === 'suicide-locked') { //如果單選選項已鎖定
      const remaining = REALITY_RELEASE_CLICKS - state.realityClickCount; //計算剩餘點擊次數
      // elements.realityHelper.textContent = `再點 ${remaining} 次，解除鎖定（${state.realityClickCount}/${REALITY_RELEASE_CLICKS}）。`; //顯示剩餘點擊次數
      elements.pastStatus.textContent = `「自殺」目前已鎖定。可嘗試連續點擊「現實」解除鎖定。`; //顯示狀態
      // realityButton.setAttribute('aria-label', `現實；再點 ${remaining} 次可解除鎖定`); //設定單選選項
    } else if (state.pastMode === 'network-locked') { //如果單選選項已鎖定
      elements.realityHelper.textContent = '目前已被鎖定，不能切換。'; //顯示狀態
      elements.pastStatus.textContent = '「網絡」已被固定，無法取消或切換其他選項。'; //顯示狀態
      realityButton.setAttribute('aria-label', '現實；目前鎖定中'); //設定單選選項
    } else if (state.pastMode === 'free') { //如果單選選項已解鎖
      elements.realityHelper.textContent = '鎖定已解除，可以自由切換或取消。'; //顯示狀態
      elements.pastStatus.textContent = state.pastChoice
        ? `目前選擇「${choiceLabel(state.pastChoice)}」。現在可以點擊其他選項切換，或再次點擊同一項取消。` //顯示狀態
        : '鎖定已解除。現在可以自由選取、切換或取消選擇。'; //顯示狀態
      realityButton.setAttribute('aria-label', '現實；自由選擇模式'); //設定單選選項
    } else {
      elements.realityHelper.textContent = '回到此刻，重新看一次。'; //顯示狀態
      elements.pastStatus.textContent = state.pastChoice
        ? `目前選擇「${choiceLabel(state.pastChoice)}」。` //顯示狀態
        : '請選擇一項。選取「網絡」或「自殺」後，互動規則會改變。'; //顯示狀態
      realityButton.setAttribute('aria-label', '現實'); //設定單選選項
    }
  }

  function choiceLabel(choice) {
    return ({ network: '網絡', reality: '現實', suicide: '自殺' })[choice] || '';
  }

  function handlePastChoice(choice) { //處理過去頁面單選選項
    if (state.pastMode === 'network-locked') { //如果單選選項已鎖定
      showToast('「網絡」已固定，不能取消或切換。');
      return;
    }

    if (state.pastMode === 'suicide-locked') { //如果單選選項已鎖定
      if (choice !== 'reality') {
        showToast('目前只有「現實」能解除鎖定。');
        return;
      }
      state.realityClickCount += 1;
      if (state.realityClickCount >= REALITY_RELEASE_CLICKS) { //如果單選選項已解鎖
        state.pastChoice = 'reality';
        state.pastMode = 'free';
        showToast('已選取「現實」，鎖定解除。');
      }
      renderPastChoices();
      return;
    }

    if (state.pastMode === 'free') { //如果單選選項已解鎖
      // 解除鎖定後：同一選項再次點擊可取消；點其他選項則切換。
      state.pastChoice = state.pastChoice === choice ? null : choice;
      renderPastChoices();
      return;
    }

    // normal：網絡與自殺會鎖定；現實則是一般可切換的單選。
    if (choice === 'network') {
      state.pastChoice = 'network';
      state.pastMode = 'network-locked';
    } else if (choice === 'suicide') {
      state.pastChoice = 'suicide';
      state.pastMode = 'suicide-locked';
      state.realityClickCount = 0;
    } else {
      state.pastChoice = state.pastChoice === 'reality' ? null : 'reality';
    }
    renderPastChoices();
  }

  // ==================== 頁面切換 ====================
  function resetRotation() { //重置旋轉
    state.rotation = 720; //重置旋轉角度
    zDrag = null; //重置Z拖曳
    updateRotationVisuals(); //更新旋轉視覺
  }

  function resetNowInput() { //重置現在頁面輸入文字
    state.nowCommittedText = ''; //重置現在頁面輸入文字
    elements.nowInput.value = ''; //重置現在頁面輸入框
    elements.nowInputWrap.hidden = false; //顯示現在頁面輸入框
    elements.nowReturnButton.hidden = true; //隱藏現在頁面返回按鈕
    elements.nowReturnButton.textContent = ''; //重置現在頁面返回按鈕文字
    elements.nowWatermark.textContent = '現在'; //設定現在頁面水印
  }

  function goToPage(page) { //前往特定頁面
    closePalette(); //關閉愛心顏色面板
    state.page = page; //設定當前頁面
    resetRotation(); //重置旋轉

    elements.homeView.hidden = page !== 'home'; //隱藏首頁
    elements.pastView.hidden = page !== 'past'; //隱藏過去頁
    elements.futureView.hidden = page !== 'future'; //隱藏未來頁
    elements.nowView.hidden = page !== 'now'; //隱藏現在頁
    document.body.dataset.view = page; //設定body的data-view屬性

    if (page === 'past') renderPastChoices(); //如果是過去頁，則渲染過去頁選擇
    if (page === 'now') { //如果是現在頁
      resetNowInput(); //重置現在頁面輸入文字
      window.setTimeout(() => elements.nowInput.focus(), 80); //80毫秒後聚焦在現在頁面輸入框
    }
    if (page === 'home') { //如果是首頁
      // 回入口時重新回到中性、灰色的初始視覺；過去頁的選擇鎖定狀態則保留。
      setSlider(50, { keepHeartColor: true }); //設定滑桿
      // state.heartColor = HEART_INITIAL; //設定愛心顏色
      // elements.heartButton.style.color = HEART_INITIAL; //設定愛心按鈕顏色
      updateSideCards(50); //更新兩側狀態卡片
      updateAmbientBackground(50); //更新背景顏色
      elements.balanceSlider.style.setProperty('--thumb-color', HEART_INITIAL); //設定滑桿顏色
    }
    window.scrollTo({ top: 0, behavior: 'smooth' }); //捲動到頁面頂部
  }

  // ==================== 現在頁面：輸入文字 → 鎖定按鈕 ====================
  function updateNowWatermark() { //更新現在頁面水印
    const text = elements.nowInput.value.trim(); //獲取輸入框的文字
    elements.nowWatermark.textContent = text || '現在'; //設定現在頁面水印
    // 使用者輸入長句時，浮水印自動縮小一點，避免超出畫面太多。
    elements.nowWatermark.style.fontSize = text.length > 4 ? 'clamp(100px, 9vw, 250px)' : ''; //如果輸入超過「」個字，則將浮水印縮小一點
  }

  function commitNowText() { //提交現在頁面輸入文字
    const text = elements.nowInput.value.trim(); //獲取輸入框的文字
    if (!text) { //如果沒有輸入文字
      showToast('先輸入你的文字，再按 Enter 呀'); //顯示提示訊息
      elements.nowInput.focus(); //聚焦在現在頁面輸入框
      return;
    }
    state.nowCommittedText = text; //設定現在頁面輸入文字
    elements.nowWatermark.textContent = text; //設定現在頁面水印
    elements.nowInputWrap.hidden = true; //隱藏現在頁面輸入框
    elements.nowReturnButton.textContent = text; //設定現在頁面返回按鈕文字
    elements.nowReturnButton.hidden = false; //顯示現在頁面返回按鈕
  }

  // ==================== 事件綁定 ====================
  elements.heartButton.addEventListener('click', togglePalette); //點擊愛心按鈕
  elements.closePaletteButton.addEventListener('click', closePalette); //點擊關閉面板按鈕

  $$('.color-swatch').forEach((swatch) => { //為每個顏色區塊添加點擊事件
    swatch.addEventListener('click', () => { //點擊顏色區塊
      chooseHeartColor( //選擇愛心顏色
        swatch.dataset.color, //取得顏色
        Number(swatch.dataset.value), //取得數值
        swatch.dataset.now === 'true' //取得現在頁面
      );
    });
  });

  elements.customColor.addEventListener('input', (event) => { //當輸入框有輸入文字時
    const color = event.target.value; //取得顏色
    const value = colorToSliderValue(color); //將顏色轉換為數值
    chooseHeartColor(color, value, false); //選擇愛心顏色
  });

  // 點到選色面板以外的區域時收起面板。
  document.addEventListener('pointerdown', (event) => {
    if (!state.paletteOpen) return;
    const withinHeart = event.target.closest('.heart-stage');
    if (!withinHeart) closePalette();
  });

  elements.balanceSlider.addEventListener('pointerdown', () => { //當滑桿被按下
    // 只有從 50 左右開始，而且同一次按住拖動中先到 0 再到 100，才觸發隱藏路徑。
    sliderGesture = { //設定滑桿手勢
      startedAtMiddle: Math.abs(Number(elements.balanceSlider.value) - 50) <= 4, //如果滑桿從50左右開始
      reachedZero: false, //如果滑桿先到0再到100
    };
  });

  elements.balanceSlider.addEventListener('input', (event) => { //當滑桿被拖動
    const value = Number(event.target.value); //取得滑桿數值
    setSlider(value); //設定滑桿

    if (sliderGesture?.startedAtMiddle && value <= 1) sliderGesture.reachedZero = true; //如果滑桿先到0再到100
    if (sliderGesture?.startedAtMiddle && sliderGesture.reachedZero && value >= 99) { //如果滑桿先到0再到100
      sliderGesture = null; //設定滑桿手勢
      goToPage('now'); //前往現在頁面
    }
  });
  window.addEventListener('pointerup', () => { sliderGesture = null; }); // 當滑鼠放開時，結束滑桿手勢
  window.addEventListener('pointercancel', () => { sliderGesture = null; }); // 當滑鼠取消時，結束滑桿手勢

  elements.goPastButton.addEventListener('click', () => {
    if (state.slider < LEFT_THRESHOLD) goToPage('past'); // 如果滑桿小於左側閾值，則前往過去頁面
  });
  elements.goFutureButton.addEventListener('click', () => {
    if (state.slider > RIGHT_THRESHOLD) goToPage('future'); // 如果滑桿大於右側閾值，則前往未來頁面
  });

  // Z 可以從愛心後方或白霧前景開始拖曳；拖動角度會累積，反方向可消除模糊。
  elements.zBack.addEventListener('pointerdown', startZDrag); // 當 Z 被按下時，開始拖曳
  elements.zFront.addEventListener('pointerdown', startZDrag); // 當 Z 被按下時，開始拖曳
  window.addEventListener('pointermove', moveZDrag, { passive: false }); // 當滑鼠移動時，更新 Z 的位置
  window.addEventListener('pointerup', endZDrag); // 當滑鼠放開時，結束拖曳
  window.addEventListener('pointercancel', endZDrag); // 當滑鼠取消時，結束拖曳
  window.addEventListener('resize', updateRotationVisuals); // 當視窗大小改變時，更新 Z 的位置
  window.addEventListener('scroll', () => { // 當頁面捲動時
    if (state.page === 'home') updateRotationVisuals(); // 如果是首頁，則更新 Z 的位置
  }, { passive: true }); // 滾輪捲動不影響效能

  elements.pastChoices.forEach((button) => { // 點擊過去選擇時，處理過去選擇
    button.addEventListener('click', () => handlePastChoice(button.dataset.choice));
  });

  // 未來頁每一列可自由改字、各自勾選；指定關鍵字以 Enter 觸發跳轉。
  elements.futureOptionTexts.forEach((input) => { // 為未來的每一個選項添加監聽事件
    input.addEventListener('keydown', (event) => { // 當輸入框有輸入文字時，提交文字
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
      if (input.readOnly) return; // 如果已經固定，不再重複處理
      event.preventDefault(); // 阻止瀏覽器預設 Enter 鍵行為

      const text = input.value.trim(); // 取得輸入框的文字
      if (text === '心寒') {
        goToPage('past'); // 如果輸入心寒，則跳轉到過去頁面
      } else if (text === '心婷') {
        goToPage('now'); // 如果輸入心婷，則跳轉到現在頁面
      } else if (text === 'Z' || text === 'z') {
        resetAllToInitial();
        showToast('已重置一切'); // 顯示提示通知
        // 如果輸入 Z 或 z ，並且按下 enter，回到初始頁面，重置一切
      } else if (text) {
        // 如果是其他文字，按下 Enter 將該文字固定為選項文字，不可再更動
        input.value = text;          // 儲存去除前後空白後的文字
        input.readOnly = true;       // 設為唯讀，使用者無法再點進去編輯
        input.blur();                // 移除焦點（取消閃爍游標）
        showToast('已固定為選項文字'); // 顯示提示通知
      }
    });

  });

  elements.nowInput.addEventListener('input', updateNowWatermark); // 當輸入框有輸入文字時，更新浮水印
  elements.nowInput.addEventListener('keydown', (event) => { // 輸入 Enter 鍵時
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) { // 當輸入框有輸入文字時，提交文字
      event.preventDefault(); // 阻止瀏覽器預設 Enter 鍵行為
      commitNowText(); // 提交文字
    }
  });
  elements.nowReturnButton.addEventListener('click', () => goToPage('home')); // 點擊返回按鈕時，跳轉到首頁

  $$('[data-back-home]').forEach((button) => {
    button.addEventListener('click', () => goToPage('home')); // 點擊返回按鈕時，跳轉到首頁
  });

  // ==================== 初始畫面 ====================
  document.body.dataset.view = 'home';
  setSlider(50, { keepHeartColor: true }); // 設定滑桿位置，並保持愛心顏色不變
  state.heartColor = HEART_INITIAL; // 設定愛心顏色
  elements.heartButton.style.color = HEART_INITIAL; // 設定愛心按鈕顏色
  elements.balanceSlider.style.setProperty('--thumb-color', HEART_INITIAL); // 設定滑桿顏色
  updateHomeHeartTheme(); // 同步首頁愛心色彩
  updateRotationVisuals(); // 更新旋轉視覺效果
  renderPastChoices(); // 渲染過去選擇
  initBinaryBackground(); // 啟動 01 背景打字流動態
  if (document.fonts) {
    document.fonts.ready.then(updateRotationVisuals);
  }

  // 添加淡入效果
  document.body.classList.add('fade-in');
  setTimeout(() => {
    document.body.classList.remove('fade-in');
  }, 1000);

  // ==================== Z 連續點擊兩次：重置所有頁面回初始狀態 ====================
  let lastZClickTime = 0;
  let zPointerDownTime = 0;
  let zPointerDownX = 0;
  let zPointerDownY = 0;

  function resetAllToInitial() { // 刷新所有頁面回初始狀態
    // 1. 重置過去頁面（解除網絡／自殺鎖定，清除選擇）
    state.pastMode = 'normal';
    state.pastChoice = null;
    state.realityClickCount = 0;
    renderPastChoices();

    // 2. 重置未來頁面（清空文字、解除唯讀、取消勾選、解除禁用）
    elements.futureOptionChecks.forEach((cb) => {
      cb.checked = false;
      cb.disabled = false;
    });
    elements.futureOptionTexts.forEach((input) => {
      input.value = '';
      input.readOnly = false;
      delete input.dataset.fromPast;
    });

    // 3. 重置現在頁面（清空文字並恢復輸入框）
    resetNowInput();

    // 4. 重置愛心顏色回初始灰色
    state.heartColor = HEART_INITIAL;
    elements.heartButton.style.color = HEART_INITIAL;
    elements.balanceSlider.style.setProperty('--thumb-color', HEART_INITIAL);
    if (elements.customColor) elements.customColor.value = '#a887d2';
    updateHomeHeartTheme();

    // 5. 回到首頁並重置旋轉與滑桿
    goToPage('home');
    setSlider(50, { keepHeartColor: true });
    resetRotation();

    showToast('已重置所有頁面回到初始狀態');
  }

  function checkZDoubleClick() { // 檢查是否在純白只剩 Z 狀態下雙擊
    const progress = Math.abs(state.rotation - 720) / MAX_ROTATION;
    // 當進度達 98% 以上（對應介面「只剩下 Z」且白霧覆蓋）
    if (state.page === 'home' && progress >= 0.98) {
      const now = Date.now();
      if (now - lastZClickTime < 500) { // 500ms 內連點兩次
        lastZClickTime = 0;
        resetAllToInitial();
      } else {
        lastZClickTime = now;
      }
    }
  }

  // 記錄按下時的時間與位置（分辨是拖曳還是點擊）
  elements.zFront.addEventListener('pointerdown', (e) => {
    zPointerDownTime = Date.now();
    zPointerDownX = e.clientX;
    zPointerDownY = e.clientY;
  });

  // 放開時如果位移小於 10px 且時間短於 400ms，判定為單純點擊
  window.addEventListener('pointerup', (e) => {
    if (!zPointerDownTime) return;
    const dist = Math.hypot(e.clientX - zPointerDownX, e.clientY - zPointerDownY);
    const duration = Date.now() - zPointerDownTime;
    zPointerDownTime = 0;

    if (dist < 10 && duration < 400) {
      checkZDoubleClick();
    }
  });

  // 同時支援桌機滑鼠原生雙擊
  elements.zFront.addEventListener('dblclick', checkZDoubleClick);

  // 點擊「前往未來」按鈕時，將過去的單選內容帶入未來選項
  // 若過去單選切換了選項，會覆蓋原本帶入的那一格，不會重複佔用其他空格
  elements.goFutureButton.addEventListener('click', () => {
    const pastLabels = ['網絡', '現實', '自殺'];

    // 1. 先尋找「原本是由過去單選題帶入」的格子（透過 data-from-past 屬性或過去選項文字判定）
    const existingIndex = elements.futureOptionTexts.findIndex(
      (input) => input.dataset.fromPast === 'true' || (pastLabels.includes(input.value.trim()) && input.readOnly)
    );

    if (state.pastChoice) {
      const pastText = choiceLabel(state.pastChoice);

      // 如果已經有帶入過的格子，就覆蓋該格子；若沒有，才找第一個未鎖定的空白格
      const targetIndex = existingIndex !== -1
        ? existingIndex
        : elements.futureOptionTexts.findIndex((input) => !input.readOnly && !input.value.trim());

      // 找到目標格子後，填入新單選選項並鎖定，同時標記 data-from-past
      if (targetIndex !== -1) {
        elements.futureOptionTexts[targetIndex].value = pastText;
        elements.futureOptionTexts[targetIndex].readOnly = true;
        elements.futureOptionTexts[targetIndex].dataset.fromPast = 'true';
        elements.futureOptionChecks[targetIndex].checked = true;
        elements.futureOptionChecks[targetIndex].disabled = true;
      }
    } else if (existingIndex !== -1) {
      // 若過去頁面取消了選擇（變成未選取狀態），清空並釋放之前帶入的格子
      elements.futureOptionTexts[existingIndex].value = '';
      elements.futureOptionTexts[existingIndex].readOnly = false;
      delete elements.futureOptionTexts[existingIndex].dataset.fromPast;
      elements.futureOptionChecks[existingIndex].checked = false;
      elements.futureOptionChecks[existingIndex].disabled = false;
    }
  });

  // ==================== 0101 背景打字流動態 ====================
  function initBinaryBackground() {
    const canvas = document.getElementById('binaryCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    let lines = [];
    const fontSize = 13;
    const lineHeight = 22;

    function resize() {
      const dpr = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.scale(dpr, dpr);

      const totalLines = Math.ceil(height / lineHeight) + 2;
      const charsPerLine = Math.ceil(width / (fontSize * 0.62)) + 2;

      lines = [];
      for (let i = 0; i < totalLines; i++) {
        const initialLen = Math.floor(Math.random() * charsPerLine * 0.85);
        let str = '';
        for (let c = 0; c < initialLen; c++) {
          str += Math.random() > 0.5 ? '1' : '0';
        }
        lines.push({
          y: (i + 1) * lineHeight - 4,
          maxChars: charsPerLine,
          text: str,
          speed: Math.random() < 0.25 ? 2 : 1, // 每次增加字元數
          timer: 0,
          delay: Math.floor(Math.random() * 4) + 2, // 打字間隔幀數
          pauseAfterFull: Math.floor(Math.random() * 60) + 40,
        });
      }
    }

    function render() {
      ctx.clearRect(0, 0, width, height);
      ctx.font = `${fontSize}px "SF Mono", "Courier New", Courier, monospace`;
      ctx.fillStyle = '#34313b';
      ctx.textBaseline = 'bottom';

      for (let line of lines) {
        line.timer++;
        if (line.timer >= line.delay) {
          line.timer = 0;
          if (line.text.length < line.maxChars) {
            // 打字往右持續增加 0 或 1
            for (let s = 0; s < line.speed && line.text.length < line.maxChars; s++) {
              line.text += Math.random() > 0.5 ? '1' : '0';
            }
          } else {
            // 打滿一整行後，稍微暫停再重新從左往右打字
            line.pauseAfterFull--;
            if (line.pauseAfterFull <= 0) {
              line.text = '';
              line.pauseAfterFull = Math.floor(Math.random() * 80) + 40;
            }
          }
        }
        ctx.fillText(line.text, 2, line.y);
      }

      requestAnimationFrame(render);
    }

    window.addEventListener('resize', resize);
    resize();
    requestAnimationFrame(render);
  }



  const music = document.getElementById("backgroundMusic");
  const disc = document.getElementById("musicToggle");
  const next = document.getElementById("musicNext");
  const title = document.getElementById("musicTitle");
  const artist = document.getElementById("musicArtist");

  // 請替換成你有權播放的直接音訊網址
  const songs = [
    {
      title: "聊聊",
      artist: "周深",
      src: "聊聊.mp3"
    },
    {
      title: "寶藏",
      artist: "暖暖Nikki",
      src: "寶藏.mp3"
    },
  ];

  let currentIndex = -1;
  let userManuallyPaused = false;
  let autoplayUnlocked = false;

  // 監聽使用者的第一次任意互動（點擊、觸控、按鍵），一觸發就立即自動開始播放
  function armAutoplayUnlock() {
    if (autoplayUnlocked) return;

    const unlockEvents = ['pointerdown', 'touchstart', 'mousedown', 'keydown', 'click'];

    const tryUnlock = async () => {
      if (userManuallyPaused) {
        removeListeners();
        return;
      }
      try {
        await music.play();
        autoplayUnlocked = true;
        updateDisc();
        removeListeners();
      } catch (e) {
        // 若依然受限則保留監聽，等待下一次互動
      }
    };

    function removeListeners() {
      unlockEvents.forEach((evt) => {
        window.removeEventListener(evt, tryUnlock, true);
      });
    }

    unlockEvents.forEach((evt) => {
      window.addEventListener(evt, tryUnlock, { capture: true, passive: true });
    });
  }

  // 隨機選歌，盡量不連續重複
  function getRandomSong() {
    if (songs.length === 0) return -1;

    if (songs.length === 1) return 0;

    let index;

    do {
      index = Math.floor(Math.random() * songs.length);
    } while (index === currentIndex);

    return index;
  }

  // 更新播放與暫停圖示
  function updateDisc() {
    const playing = !music.paused && !music.ended;

    disc.classList.toggle("is-playing", playing);
    disc.classList.toggle("is-paused", !playing);

    disc.setAttribute(
      "aria-label",
      playing ? "暫停音樂" : "播放音樂"
    );
  }

  // 播放指定歌曲
  async function playSong(index) {
    if (index < 0 || index >= songs.length) return;

    currentIndex = index;
    const song = songs[index];

    title.textContent = song.title;
    artist.textContent = song.artist;

    music.src = song.src;
    music.load();

    try {
      await music.play();
      autoplayUnlocked = true;
      userManuallyPaused = false;
      updateDisc();
    } catch (error) {
      // 瀏覽器若阻擋未經點擊的直接自動播放，立即佈署「任意處點擊即播放」監聽
      updateDisc();
      // 保留目前歌曲的歌手名稱；等待使用者互動解鎖播放。
      armAutoplayUnlock();
    }
  }

  // 隨機播放下一首
  function playNext() {
    const index = getRandomSong();
    playSong(index);
  }

  // 點擊圓圈：暫停或繼續
  disc.addEventListener("click", async function (e) {
    e.stopPropagation();
    if (music.paused) {
      userManuallyPaused = false;
      // 尚未選歌時，先隨機選一首
      if (!music.src || currentIndex === -1) {
        await playSong(getRandomSong());
        return;
      }

      try {
        await music.play();
        autoplayUnlocked = true;
      } catch (error) {
        artist.textContent = "目前無法播放，請檢查音訊來源";
      }
    } else {
      userManuallyPaused = true;
      music.pause();
    }

    updateDisc();
  });

  // 點擊下一首
  next.addEventListener("click", function (e) {
    e.stopPropagation();
    playNext();
  });

  // 播放狀態變化時更新圖示
  music.addEventListener("play", updateDisc);
  music.addEventListener("pause", updateDisc);
  music.addEventListener("ended", playNext);

  // 音訊載入或播放失敗時
  music.addEventListener("error", function () {
    artist.textContent = "音樂載入失敗，請檢查音訊網址";
    updateDisc();
  });

  // 進入網頁時立即啟動自動播放
  function initAutoPlay() {
    const initialSong = getRandomSong();
    playSong(initialSong);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAutoPlay);
  } else {
    initAutoPlay();
  }



  /* ===== 1. 找到 HTML 裡的元素 ===== */
  const cursor = document.querySelector(".custom-cursor");
  const effectsLayer = document.querySelector(".effects-layer");

  const canUseMouse = window.matchMedia(
    "(hover: hover) and (pointer: fine)"
  ).matches;

  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  /* 各頁面專屬星塵色彩主題 */
  const dustColorsByPage = {
    home: [
      "#7e6ba8",
      "#4d91bd",
      "#b95f78",
      "#6a7cb2"
    ],
    past: [
      "#3f8db8",
      "#5ca5cd",
      "#85c3e5",
      "#a8daf2"
    ],
    future: [
      "#f7a9be",
      "#ffc4d4",
      "#e8829f",
      "#ffffff"
    ],
    now: [
      "#976ec4",
      "#b392de",
      "#7855a3",
      "#dccbf2"
    ]
  };

  /* ===== 2. 移動星星鼠標 ===== */
  if (canUseMouse) {
    document.addEventListener("mousemove", function (event) {
      const x = event.clientX;
      const y = event.clientY;

      // 讓星星移動到鼠標目前的位置
      cursor.style.transform =
        `translate(${x}px, ${y}px) translate(-50%, -50%)`;

      // 每次移動都有機會產生星塵
      if (!reduceMotion && Math.random() < 0.65) {
        createDust(x, y);
      }
    });

    // 鼠標離開網頁時，隱藏星星
    document.addEventListener("mouseleave", function () {
      cursor.style.opacity = "0";
    });

    document.addEventListener("mouseenter", function () {
      cursor.style.opacity = "1";
    });

    /* ===== 3. 點擊時產生光圈 ===== */
    document.addEventListener("click", function (event) {
      createRipple(event.clientX, event.clientY);
    });


    let isMouseDown = false;
    let heartClickTimer = null;

    function showHeart() {
      isMouseDown = true;
      cursor.classList.add("is-clicking");
      if (heartClickTimer) clearTimeout(heartClickTimer);
    }

    function hideHeart() {
      isMouseDown = false;
      if (heartClickTimer) clearTimeout(heartClickTimer);
      // 保持至少 280ms 的愛心展示時間，避免極速點擊時動畫來不及展開就被移除
      heartClickTimer = setTimeout(() => {
        if (!isMouseDown) {
          cursor.classList.remove("is-clicking");
        }
      }, 280);
    }

    /* 按下滑鼠 / 觸控時：星星變愛心 */
    window.addEventListener("pointerdown", function (event) {
      if (event.button === 0 || event.pointerType === "touch") {
        cursor.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -50%)`;
        showHeart();
      }
    }, { capture: true });

    /* 放開滑鼠 / 觸控結束：恢復星星 */
    window.addEventListener("pointerup", function () {
      hideHeart();
    }, { capture: true });

    window.addEventListener("pointercancel", function () {
      hideHeart();
    }, { capture: true });

    /* 切換視窗或失去焦點時，避免愛心卡住 */
    window.addEventListener("blur", function () {
      isMouseDown = false;
      cursor.classList.remove("is-clicking");
    });
  }

  /* ===== 4. 建立星塵 ===== */
  function createDust(x, y) {
    const dust = document.createElement("span");

    dust.className = "dust";

    // 隨機大小：2～5 px
    const size = Math.random() * 3 + 2;

    // 隨機散開的方向與距離
    const dx = (Math.random() - 0.5) * 36;
    const dy = (Math.random() - 0.5) * 36;

    // 依據目前頁面挑選星塵顏色
    const palette = dustColorsByPage[state.page] || dustColorsByPage.home;
    const color = palette[Math.floor(Math.random() * palette.length)];

    dust.style.left = `${x}px`;
    dust.style.top = `${y}px`;
    dust.style.setProperty("--size", `${size}px`);
    dust.style.setProperty("--dx", `${dx}px`);
    dust.style.setProperty("--dy", `${dy}px`);
    dust.style.setProperty("--color", color);

    effectsLayer.appendChild(dust);

    // 動畫結束後移除元素，避免累積
    dust.addEventListener("animationend", function () {
      dust.remove();
    }, { once: true });
  }

  /* ===== 5. 建立點擊光圈 ===== */
  function createRipple(x, y) {
    const ripple = document.createElement("span");

    ripple.className = "click-ripple";
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;

    // 減少動態效果的模式下，縮短動畫
    if (reduceMotion) {
      ripple.style.animationDuration = "150ms";
    }

    effectsLayer.appendChild(ripple);

    // 動畫結束後移除元素
    ripple.addEventListener("animationend", function () {
      ripple.remove();
    }, { once: true });
  }

})();