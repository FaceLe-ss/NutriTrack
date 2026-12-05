/**
 * NutriTrack PWA — Main Application Controller
 */

class NutriApp {
  constructor() {
    this.currentDateStr = this.getTodayDateStr();
    this.settings = null;
    this.todayMeals = [];
    this.tempScanResult = null; // For holding AI scan before saving
    this.currentMealToEdit = null;
    this.historyTypeFilter = 'Все';
    this.historyPeriodFilter = 'all';
  }

  async init() {
    // Register Service Worker for PWA capabilities
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js?v=20')
        .then((reg) => {
          console.log('Service Worker registered');
          try { reg.update(); } catch (e) {}
        })
        .catch((err) => console.log('Service Worker registration failed:', err));
    }

    // Load settings
    this.settings = await window.NutriStorage.getSettings();

    // Apply saved Theme (dark / light)
    this.applyTheme(this.settings.theme || 'dark');

    // Render header date
    this.renderDateHeader();

    // Setup Event Listeners
    this.setupEventListeners();

    // Check if API key is present; if not, show gentle onboarding banner or prompt
    if (!this.settings.gemini_api_key) {
      console.log('No Gemini API key configured yet.');
    }

    // Refresh UI with today's data
    await this.refreshData();
  }

  // --- THEME MANAGEMENT ---

  applyTheme(theme) {
    const isLight = theme === 'light';
    const effectiveTheme = isLight ? 'light' : 'dark';

    document.documentElement.setAttribute('data-theme', effectiveTheme);

    // Update Meta Theme Color for Safari Status Bar
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', isLight ? '#f8fafc' : '#090d16');
    }

    const metaStatusBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (metaStatusBar) {
      metaStatusBar.setAttribute('content', isLight ? 'default' : 'black-translucent');
    }

    // Update Header Icon
    const headerIcon = document.getElementById('headerThemeIcon');
    if (headerIcon) {
      headerIcon.textContent = isLight ? '☀️' : '🌙';
    }

    // Update Two-Button Pill in Header (Moon and Sun)
    const moonBtn = document.getElementById('themeMoonBtn');
    const sunBtn = document.getElementById('themeSunBtn');
    if (moonBtn && sunBtn) {
      if (isLight) {
        sunBtn.classList.add('active');
        moonBtn.classList.remove('active');
      } else {
        moonBtn.classList.add('active');
        sunBtn.classList.remove('active');
      }
    }

    // Update segmented buttons in Settings
    const darkBtn = document.getElementById('themeDarkBtn');
    const lightBtn = document.getElementById('themeLightBtn');

    if (darkBtn && lightBtn) {
      if (isLight) {
        lightBtn.style.backgroundColor = 'var(--bg-surface)';
        lightBtn.style.color = 'var(--text-main)';
        lightBtn.style.boxShadow = '0 2px 6px rgba(0,0,0,0.08)';

        darkBtn.style.backgroundColor = 'transparent';
        darkBtn.style.color = 'var(--text-muted)';
        darkBtn.style.boxShadow = 'none';
      } else {
        darkBtn.style.backgroundColor = 'var(--bg-surface)';
        darkBtn.style.color = 'var(--text-main)';
        darkBtn.style.boxShadow = '0 2px 6px rgba(0,0,0,0.2)';

        lightBtn.style.backgroundColor = 'transparent';
        lightBtn.style.color = 'var(--text-muted)';
        lightBtn.style.boxShadow = 'none';
      }
    }
  }

  async setTheme(theme) {
    this.applyTheme(theme);
    await window.NutriStorage.saveSettings({ theme });
    this.settings = await window.NutriStorage.getSettings();
  }

  async toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    const nextTheme = current === 'dark' ? 'light' : 'dark';
    await this.setTheme(nextTheme);
  }

  // --- LOCAL CALENDAR DATE HELPERS (Timezone-Proof) ---

  formatDateStr(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  parseDateStr(str) {
    if (!str) return new Date();
    const parts = str.split('-').map(Number);
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0); // 12:00:00 noon prevents any DST / UTC offset crossings
    }
    return new Date();
  }

  getTodayDateStr() {
    return this.formatDateStr(new Date());
  }

  formatReadableDate(dateStr) {
    const d = this.parseDateStr(dateStr);
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  renderDateHeader() {
    const todayStr = this.getTodayDateStr();
    const isToday = this.currentDateStr === todayStr;

    // Current date label (top header)
    const dateElem = document.getElementById('currentDateLabel');
    const d = this.parseDateStr(this.currentDateStr);
    const options = { weekday: 'long', day: 'numeric', month: 'long' };
    const formatted = d.toLocaleDateString('ru-RU', options);
    const capDate = formatted.charAt(0).toUpperCase() + formatted.slice(1);

    if (dateElem) {
      if (this.settings?.user_name) {
        dateElem.textContent = `${capDate} · ${this.settings.user_name}`;
      } else {
        dateElem.textContent = capDate;
      }
    }

    // Date navigator in main view
    const navText = document.getElementById('dateNavText');
    const todayBadge = document.getElementById('dateNavTodayBadge');
    const returnTodayBtn = document.getElementById('dateNavReturnTodayBtn');

    if (navText) {
      navText.textContent = isToday ? `Сегодня, ${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}` : capDate;
    }
    if (todayBadge) {
      todayBadge.style.display = isToday ? 'inline-block' : 'none';
    }
    if (returnTodayBtn) {
      returnTodayBtn.style.display = isToday ? 'none' : 'inline-flex';
    }
  }

  changeDate(deltaDays) {
    const cur = this.parseDateStr(this.currentDateStr);
    cur.setDate(cur.getDate() + deltaDays);
    this.currentDateStr = this.formatDateStr(cur);
    this.renderDateHeader();
    this.refreshData();
  }

  goToToday() {
    this.currentDateStr = this.getTodayDateStr();
    this.renderDateHeader();
    this.refreshData();
    this.showToast('📅 Переключено на сегодняшний день');
  }

  jumpToDate(dateStr) {
    if (!dateStr) return;
    this.currentDateStr = dateStr;
    this.closeHistoryModal();
    this.renderDateHeader();
    this.refreshData();
    this.showToast(`📅 Переключено на ${this.formatReadableDate(dateStr)}`);
  }

  openDatePicker() {
    const picker = document.getElementById('hiddenDatePicker');
    if (picker) {
      picker.value = this.currentDateStr;
      if (typeof picker.showPicker === 'function') {
        picker.showPicker();
      } else {
        picker.click();
      }
    }
  }

  onDatePicked(dateValue) {
    if (dateValue) {
      this.currentDateStr = dateValue;
      this.renderDateHeader();
      this.refreshData();
    }
  }

  async refreshData() {
    this.todayMeals = await window.NutriStorage.getMealsByDate(this.currentDateStr);
    const summary = await window.NutriStorage.getDaySummary(this.currentDateStr);
    this.settings = await window.NutriStorage.getSettings();

    try { this.renderCalorieGauge(summary); } catch (e) { console.error('renderCalorieGauge error:', e); }
    try { this.renderMacros(summary); } catch (e) { console.error('renderMacros error:', e); }
    try { this.renderXEBanner(summary); } catch (e) { console.error('renderXEBanner error:', e); }
    try { this.renderXEPlanStrip(); } catch (e) { console.error('renderXEPlanStrip error:', e); }
    try { this.renderMealsList(this.todayMeals); } catch (e) { console.error('renderMealsList error:', e); }
  }

  renderCalorieGauge(summary) {
    const target = Number(this.settings.target_calories) || 2100;
    const consumed = Math.round(summary.calories);
    const isExceeded = consumed > target;
    const diff = Math.abs(consumed - target);

    const radius = 50;
    const perimeter = 2 * Math.PI * radius; // ~314.15
    const progress = Math.min(1, consumed / target);
    const strokeOffset = isExceeded ? 0 : perimeter * (1 - progress);

    const circle = document.getElementById('gaugeCircleProgress');
    if (circle) {
      circle.style.strokeDasharray = perimeter;
      circle.style.strokeDashoffset = strokeOffset;
      circle.style.stroke = isExceeded ? '#ef4444' : 'var(--color-calories)';
    }

    const remainingElem = document.getElementById('gaugeRemainingNumber');
    if (remainingElem) {
      if (isExceeded) {
        remainingElem.textContent = `+${diff.toLocaleString('ru-RU')}`;
        remainingElem.style.color = '#ef4444';
        remainingElem.style.fontSize = diff >= 1000 ? '22px' : '26px';
      } else {
        remainingElem.textContent = (target - consumed).toLocaleString('ru-RU');
        remainingElem.style.color = 'var(--text-main)';
        remainingElem.style.fontSize = (target - consumed) >= 1000 ? '22px' : '26px';
      }
    }

    const remainingLabel = document.getElementById('gaugeRemainingLabel');
    if (remainingLabel) {
      if (isExceeded) {
        remainingLabel.textContent = 'превышено';
        remainingLabel.style.color = '#ef4444';
      } else {
        remainingLabel.textContent = 'осталось';
        remainingLabel.style.color = 'var(--text-muted)';
      }
    }

    const consumedElem = document.getElementById('gaugeConsumedNumber');
    if (consumedElem) {
      consumedElem.textContent = consumed.toLocaleString('ru-RU');
      consumedElem.style.color = isExceeded ? '#ef4444' : '';
    }

    const gaugeXe = document.getElementById('gaugeConsumedXE');
    if (gaugeXe) {
      gaugeXe.textContent = `· ${summary.bread_units} ХЕ`;
    }

    const excessNotice = document.getElementById('gaugeExcessNotice');
    if (excessNotice) {
      if (isExceeded) {
        excessNotice.textContent = `⚠️ Превышено на ${diff.toLocaleString('ru-RU')} ккал`;
        excessNotice.style.display = 'block';
      } else {
        excessNotice.style.display = 'none';
      }
    }

    const targetElem = document.getElementById('gaugeTargetNumber');
    if (targetElem) {
      targetElem.textContent = target.toLocaleString('ru-RU');
    }
  }

  renderMacros(summary) {
    const targetP = Number(this.settings.target_protein) || 140;
    const targetF = Number(this.settings.target_fat) || 70;
    const targetC = Number(this.settings.target_carbs) || 220;

    const curP = Math.round(summary.protein);
    const curF = Math.round(summary.fat);
    const curC = Math.round(summary.carbs);

    // Protein
    const pctP = Math.min(100, Math.round((curP / targetP) * 100));
    const pVal = document.getElementById('proteinCurrentVal');
    if (pVal) pVal.innerHTML = `${curP} <small>/ ${targetP}г</small>`;
    const pPct = document.getElementById('proteinPercent');
    if (pPct) pPct.textContent = `${pctP}%`;
    const pBar = document.getElementById('proteinBarFill');
    if (pBar) pBar.style.width = `${pctP}%`;

    // Fat
    const pctF = Math.min(100, Math.round((curF / targetF) * 100));
    const fVal = document.getElementById('fatCurrentVal');
    if (fVal) fVal.innerHTML = `${curF} <small>/ ${targetF}г</small>`;
    const fPct = document.getElementById('fatPercent');
    if (fPct) fPct.textContent = `${pctF}%`;
    const fBar = document.getElementById('fatBarFill');
    if (fBar) fBar.style.width = `${pctF}%`;

    // Carbs
    const pctC = Math.min(100, Math.round((curC / targetC) * 100));
    const cVal = document.getElementById('carbsCurrentVal');
    if (cVal) cVal.innerHTML = `${curC} <small>/ ${targetC}г</small>`;
    const cPct = document.getElementById('carbsPercent');
    if (cPct) cPct.textContent = `${pctC}%`;
    const cBar = document.getElementById('carbsBarFill');
    if (cBar) cBar.style.width = `${pctC}%`;
    const carbsXe = document.getElementById('carbsCurrentXE');
    if (carbsXe) {
      carbsXe.textContent = `${summary.bread_units} ХЕ`;
    }
  }

  getDailyXEPlan(meals = this.todayMeals) {
    const s = this.settings || {};
    const xeRatio = Number(s.xe_ratio) || 10;
    const targetCalories = Number(s.target_calories) || 2100;
    const targetProtein = Number(s.target_protein) || 140;
    const targetFat = Number(s.target_fat) || 70;
    const targetCarbs = Number(s.target_carbs) || 220;
    const age = Number(s.user_age) || 35;
    const gender = s.user_gender || 'male';

    const dailyTargetXE = Number((targetCarbs / xeRatio).toFixed(1));
    const macroCalories = targetProtein * 4 + targetFat * 9 + targetCarbs * 4;
    const recommendedCarbsForCalories = Math.round((targetCalories * 0.40) / 4);
    const recommendedXEForCalories = Number((recommendedCarbsForCalories / xeRatio).toFixed(1));

    // Meal distribution: Breakfast 25%, Lunch 35%, Dinner 25%, Snacks 15%
    const breakfastTarget = Number((dailyTargetXE * 0.25).toFixed(1));
    const lunchTarget = Number((dailyTargetXE * 0.35).toFixed(1));
    const dinnerTarget = Number((dailyTargetXE * 0.25).toFixed(1));
    const snackTarget = Number(Math.max(0.5, dailyTargetXE - breakfastTarget - lunchTarget - dinnerTarget).toFixed(1));

    const targetsByType = {
      'Завтрак': breakfastTarget,
      'Обед': lunchTarget,
      'Ужин': dinnerTarget,
      'Перекус': snackTarget
    };

    const consumedByType = {
      'Завтрак': 0,
      'Обед': 0,
      'Ужин': 0,
      'Перекус': 0
    };

    let totalConsumedXE = 0;
    (meals || []).forEach((m) => {
      const xe = Number(m.bread_units) || 0;
      totalConsumedXE += xe;
      const type = Object.prototype.hasOwnProperty.call(consumedByType, m.type) ? m.type : 'Перекус';
      consumedByType[type] += xe;
    });

    Object.keys(consumedByType).forEach((k) => {
      consumedByType[k] = Number(consumedByType[k].toFixed(1));
    });
    totalConsumedXE = Number(totalConsumedXE.toFixed(1));

    const avgMainMealXE = Number(((breakfastTarget + lunchTarget + dinnerTarget) / 3).toFixed(1));
    const remainingDailyXE = Number((dailyTargetXE - totalConsumedXE).toFixed(1));

    return {
      xeRatio,
      age,
      gender,
      targetCalories,
      macroCalories,
      targetCarbs,
      dailyTargetXE,
      recommendedCarbsForCalories,
      recommendedXEForCalories,
      avgMainMealXE,
      targetsByType,
      consumedByType,
      totalConsumedXE,
      remainingDailyXE
    };
  }

  renderXEBanner(summary) {
    const plan = this.getDailyXEPlan(this.todayMeals);
    const dailyTarget = Math.max(0.1, Number(plan.dailyTargetXE) || 16);
    const consumed = Number(summary.bread_units) || 0;

    const xeElem = document.getElementById('todayTotalXE');
    if (xeElem) {
      xeElem.textContent = `${consumed} / ${plan.dailyTargetXE}`;
    }

    const xeBar = document.getElementById('todayXeBarFill');
    if (xeBar) {
      const pct = Math.min(100, Math.round((consumed / dailyTarget) * 100));
      xeBar.style.width = `${pct}%`;
      xeBar.style.backgroundColor = consumed > dailyTarget + 0.5 ? '#ef4444' : 'var(--color-xe)';
    }
  }

  renderXEPlanStrip() {
    const strip = document.getElementById('mealXeStrip');
    if (!strip) return;

    const plan = this.getDailyXEPlan(this.todayMeals);
    const currentType = window.NutriStorage.detectMealType();
    const order = ['Завтрак', 'Обед', 'Ужин', 'Перекус'];

    strip.innerHTML = order.map((type) => {
      const target = plan.targetsByType[type] || 0;
      const consumed = plan.consumedByType[type] || 0;
      const pct = target > 0 ? Math.min(100, Math.round((consumed / target) * 100)) : 0;
      const isCurrent = type === currentType;
      const isExceeded = consumed > target + 0.3;

      return `
        <div class="meal-xe-slot ${isCurrent ? 'is-current' : ''} ${isExceeded ? 'is-exceeded' : ''}">
          <div class="meal-xe-slot-top">
            <span>${type}</span>
          </div>
          <div class="meal-xe-slot-val">${consumed} <small>/ ${target}</small></div>
          <div class="meal-xe-slot-bar">
            <div class="meal-xe-slot-fill" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  openXePlanModal() {
    const overlay = document.getElementById('xePlanModalOverlay');
    const body = document.getElementById('xePlanModalBody');
    if (!overlay || !body) return;

    const insulinEnabled = this.settings?.insulin_enabled === true;
    const titleElem = document.getElementById('xePlanModalTitle');
    if (titleElem) {
      titleElem.textContent = insulinEnabled ? 'План ХЕ и доз инсулина' : 'План ХЕ на день';
    }
    const settingsBtn = document.getElementById('xePlanSettingsBtn');
    if (settingsBtn) {
      settingsBtn.textContent = insulinEnabled ? '⚙️ Настроить норму калорий, ХЕ и дозы инсулина' : '⚙️ Настроить норму калорий и ХЕ';
    }

    const plan = this.getDailyXEPlan(this.todayMeals);
    const currentType = window.NutriStorage.detectMealType();
    const basal = Number(this.settings?.basal_insulin) || 20;
    const bolusAvg = Number(this.settings?.bolus_avg) || 7;
    const icrB = Number(this.settings?.icr_breakfast) || 1.7;
    const icrL = Number(this.settings?.icr_lunch) || 1.5;
    const icrD = Number(this.settings?.icr_dinner) || 1.3;

    const slots = [
      { type: 'Завтрак', emoji: '🥣', pct: '25%', note: 'Утром резистентность выше — лучше медленные углеводы' },
      { type: 'Обед', emoji: '🥗', pct: '35%', note: 'Основной углеводный прием в пик дневной активности' },
      { type: 'Ужин', emoji: '🍲', pct: '25%', note: 'Желательно за 3–4 ч до сна для ровной ночи' },
      { type: 'Перекус', emoji: '☕', pct: '15%', note: '1–2 легких перекуса (фрукты, кисломолочное)' }
    ];

    const hasMismatch = Math.abs(plan.macroCalories - plan.targetCalories) > 150;
    const genderLabel = plan.gender === 'female' ? 'Женщина' : 'Мужчина';
    const normativeRange = plan.targetCalories <= 1850
      ? '14–17 ХЕ (снижение веса / умеренный дефицит)'
      : '18–22 ХЕ (поддержание веса и обычная активность)';

    const rowsHtml = slots.map((s) => {
      const targetXE = plan.targetsByType[s.type];
      const consumedXE = plan.consumedByType[s.type];
      const remainingXE = Number((targetXE - consumedXE).toFixed(1));
      const calc = this.getInsulinCalculation(targetXE, s.type);
      const isCurrent = s.type === currentType;

      return `
        <div class="xe-plan-row ${isCurrent ? 'is-active' : ''}">
          <div style="flex:1;">
            <div style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:700;">
              <span>${s.emoji} ${s.type}</span>
              <span style="font-size:10px;color:var(--text-muted);font-weight:600;">(${s.pct})</span>
              ${isCurrent ? '<span style="font-size:9px;background:rgba(249,115,22,0.2);color:var(--color-xe);padding:1px 6px;border-radius:999px;">сейчас</span>' : ''}
            </div>
            <div style="font-size:10px;color:var(--text-muted);margin-top:2px;line-height:1.3;">${s.note}</div>
            <div style="font-size:10.5px;margin-top:4px;color:var(--text-main);">
              Съедено: <strong>${consumedXE} ХЕ</strong> · ${remainingXE >= 0 ? `осталось ${remainingXE} ХЕ` : `<span style="color:#ef4444;">превышение +${Math.abs(remainingXE)} ХЕ</span>`}
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div style="font-size:15px;font-weight:900;color:var(--color-xe);">~${targetXE} ХЕ</div>
            ${calc.enabled ? `<div style="font-size:10.5px;font-weight:700;color:var(--color-protein);margin-top:2px;">💉 ~${calc.dose} ед. <small style="font-weight:400;color:var(--text-muted);">(УК ${calc.icr})</small></div>` : ''}
          </div>
        </div>
      `;
    }).join('');

    const insulinSummaryHtml = insulinEnabled ? `
      <div style="background:rgba(14,165,233,0.1);border:1px solid rgba(14,165,233,0.3);border-radius:14px;padding:12px;">
        <div style="font-size:12px;font-weight:700;color:var(--color-protein);margin-bottom:4px;">💉 Связь с вашими дозами инсулина</div>
        <div style="font-size:11px;color:var(--text-main);line-height:1.4;">
          • Длинный (базал): <strong>${basal} ед./сут</strong><br/>
          • Короткий на средний прием: <strong>~${bolusAvg} ед.</strong><br/>
          • Активные коэффициенты: Завтрак <strong>${icrB}</strong> · Обед <strong>${icrL}</strong> · Ужин <strong>${icrD}</strong> ед./ХЕ.<br/>
          • Средний основной прием по плану: <strong>${plan.avgMainMealXE} ХЕ</strong>.
        </div>
      </div>
    ` : '';

    body.innerHTML = `
      <div style="background:var(--bg-primary);border:1px solid var(--border-color);border-radius:16px;padding:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Ваш ориентир на сутки</span>
          <span style="font-size:16px;font-weight:900;color:var(--color-xe);">${plan.totalConsumedXE} / ${plan.dailyTargetXE} ХЕ</span>
        </div>
        <div style="font-size:11.5px;color:var(--text-main);line-height:1.45;">
          Для профиля <strong>${genderLabel}, ${plan.age} лет</strong> с диабетом норма при <strong>${plan.targetCalories.toLocaleString('ru-RU')} ккал</strong> составляет <strong>${normativeRange}</strong> (1 ХЕ = ${plan.xeRatio}г углеводов).
        </div>
        <div style="font-size:11px;color:var(--text-muted);margin-top:6px;">
          По вашим настройкам задано <strong>${plan.targetCarbs} г</strong> углеводов = <strong>${plan.dailyTargetXE} ХЕ/сут</strong>.
        </div>
        ${hasMismatch ? `
          <div style="margin-top:8px;padding:8px 10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);border-radius:10px;font-size:11px;line-height:1.35;">
            ⚠️ Ваши БЖУ суммарно дают <strong>${plan.macroCalories.toLocaleString('ru-RU')} ккал</strong>, а цель стоит <strong>${plan.targetCalories.toLocaleString('ru-RU')} ккал</strong>. Для ${plan.targetCalories} ккал сбалансированная норма углеводов ≈ <strong>${plan.recommendedCarbsForCalories} г (${plan.recommendedXEForCalories} ХЕ)</strong>.
          </div>
        ` : ''}
      </div>

      <div style="display:flex;flex-direction:column;gap:8px;">
        <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;padding:0 2px;">Распределение по приемам пищи</div>
        ${rowsHtml}
      </div>

      ${insulinSummaryHtml}
    `;

    overlay.classList.add('active');
  }

  closeXePlanModal() {
    document.getElementById('xePlanModalOverlay')?.classList.remove('active');
  }

  renderMealsList(meals) {
    const container = document.getElementById('mealsContainer');
    const countLabel = document.getElementById('mealsCountLabel');
    if (!container) return;

    if (countLabel) {
      countLabel.textContent = `${meals.length} ${this.declension(meals.length, ['блюдо', 'блюда', 'блюд'])}`;
    }

    if (meals.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🍽️</div>
          <div class="empty-state-title">Пока ничего не записано</div>
          <div class="empty-state-sub">Сфотографируйте блюдо, продиктуйте голосом или введите вручную с помощью кнопок ниже.</div>
        </div>
      `;
      return;
    }

    container.innerHTML = meals.map((m) => this.renderMealCardHtml(m)).join('');
  }

  renderMealCardHtml(m) {
    const typeEmoji = this.getMealEmoji(m.type);
    const thumbContent = m.photo
      ? `<img src="${m.photo}" alt="${this.escapeHtml(m.name)}" class="meal-thumb" />`
      : `<div class="meal-thumb">${typeEmoji}</div>`;

    const breakdownPreview = Array.isArray(m.breakdown) && m.breakdown.length > 1
      ? `<div class="meal-breakdown-preview">🧾 ${m.breakdown.map((b) => `${this.escapeHtml(b.item || b.name || 'Продукт')} (${Math.round(Number(b.weight_g) || 0)}г)`).join(', ')}</div>`
      : '';

    return `
      <div class="meal-card" onclick="window.app.openMealDetailModal('${m.id}')">
        ${thumbContent}
        <div class="meal-info">
          <div class="meal-title-row">
            <span class="meal-title">${this.escapeHtml(m.name)}</span>
            <span class="meal-cals">${m.calories} ккал</span>
          </div>
          <div class="meal-meta-row" style="gap:6px;">
            <span>${m.type} · ${m.time} · ${m.weight_g}г</span>
            <span style="color:var(--color-xe);font-weight:700;">· ${m.bread_units} ХЕ</span>
          </div>
          <div class="meal-macros-row">
            <span>Б ${m.protein}г</span>
            <span>Ж ${m.fat}г</span>
            <span>У ${m.carbs}г</span>
          </div>
          ${breakdownPreview}
          ${m.comment ? `<div style="font-size:11px;color:var(--text-muted);margin-top:3px;font-style:italic;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">💬 ${this.escapeHtml(m.comment)}</div>` : ''}
        </div>
      </div>
    `;
  }

  getMealEmoji(type) {
    switch (type) {
      case 'Завтрак': return '🥣';
      case 'Обед': return '🥗';
      case 'Перекус': return '☕';
      case 'Ужин': return '🍲';
      default: return '🍽️';
    }
  }

  declension(number, words) {
    return words[(number % 100 > 4 && number % 100 < 20) ? 2 : [2, 0, 1, 1, 1, 2][(number % 10 < 5) ? Math.abs(number) % 10 : 5]];
  }

  escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  // --- ACTIONS & DIALOGS ---

  setupEventListeners() {
    // Camera file input listener
    const cameraInput = document.getElementById('cameraInput');
    if (cameraInput) {
      cameraInput.addEventListener('change', (e) => this.handleCameraCapture(e));
    }

    // Modal close overlay clicks
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          overlay.classList.remove('active');
          if (overlay.id === 'voiceModalOverlay') {
            this.cancelVoiceRecording();
          }
        }
      });
    });

    // Auto-recalculate Calories, Protein, Fat, Carbs, XE, and Insulin when weight is changed in verification modal
    const scanWeightInput = document.getElementById('scanWeightInput');
    if (scanWeightInput) {
      scanWeightInput.addEventListener('input', (e) => {
        this.onScanWeightChange(e.target.value);
      });
    }

    // Auto-recalculate ХЕ, Insulin and update macro ratios when carbs/macros are manually changed in verification modal
    const editCarbsInput = document.getElementById('scanCarbsInput');
    if (editCarbsInput) {
      editCarbsInput.addEventListener('input', (e) => {
        const carbs = Math.max(0, Number(e.target.value) || 0);
        this.updateVerificationInsulin(carbs);
        this.onManualMacroChange();
      });
    }

    const editCaloriesInput = document.getElementById('scanCaloriesInput');
    if (editCaloriesInput) {
      editCaloriesInput.addEventListener('input', () => this.onManualMacroChange());
    }

    const editProteinInput = document.getElementById('scanProteinInput');
    if (editProteinInput) {
      editProteinInput.addEventListener('input', () => this.onManualMacroChange());
    }

    const editFatInput = document.getElementById('scanFatInput');
    if (editFatInput) {
      editFatInput.addEventListener('input', () => this.onManualMacroChange());
    }

    // Universal Swipe-Down-To-Dismiss for all bottom sheets
    this.setupSwipeToDismiss();
  }

  setupSwipeToDismiss() {
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      const sheet = overlay.querySelector('.bottom-sheet');
      if (!sheet) return;

      let startY = 0;
      let currentY = 0;
      let isDragging = false;
      let canDrag = false;

      sheet.addEventListener('touchstart', (e) => {
        // Can only drag down if sheet is scrolled to the top
        if (sheet.scrollTop <= 2) {
          canDrag = true;
          startY = e.touches[0].clientY;
          currentY = startY;
          isDragging = false;
        } else {
          canDrag = false;
        }
      }, { passive: true });

      sheet.addEventListener('touchmove', (e) => {
        if (!canDrag) return;
        currentY = e.touches[0].clientY;
        const deltaY = currentY - startY;

        if (deltaY > 0) {
          isDragging = true;
          sheet.style.transform = `translateY(${deltaY}px)`;
          sheet.style.transition = 'none';
        }
      }, { passive: true });

      sheet.addEventListener('touchend', () => {
        if (!canDrag || !isDragging) return;
        const deltaY = currentY - startY;
        sheet.style.transition = 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)';

        if (deltaY > 80) {
          // Close sheet
          sheet.style.transform = 'translateY(100%)';
          setTimeout(() => {
            overlay.classList.remove('active');
            sheet.style.transform = '';
            sheet.style.transition = '';
            if (overlay.id === 'voiceModalOverlay') {
              window.app.cancelVoiceRecording();
            }
          }, 220);
        } else {
          // Snap back
          sheet.style.transform = 'translateY(0)';
          setTimeout(() => {
            sheet.style.transform = '';
            sheet.style.transition = '';
          }, 250);
        }
        canDrag = false;
        isDragging = false;
      }, { passive: true });
    });
  }

  hasValidApiKey() {
    return !!(this.settings?.openrouter_api_key && this.settings.openrouter_api_key.trim());
  }

  openApiErrorModal(reason = 'invalid_key', rawError = '') {
    const overlay = document.getElementById('apiErrorModalOverlay');
    if (!overlay) {
      this.openSettingsModal('🔑 Укажите действующий API-ключ OpenRouter в настройках.', true);
      return;
    }

    const titleEl = document.getElementById('apiErrorModalTitle');
    const subtitleEl = document.getElementById('apiErrorSubtitle');
    const rawCodeEl = document.getElementById('apiErrorRawCode');
    const stepsEl = document.getElementById('apiErrorStepsContainer');
    const linkEl = document.getElementById('apiErrorExternalLink');

    const guides = {
      invalid_key: {
        title: '🔑 Ключ ИИ недействителен (401)',
        subtitle: 'OpenRouter отклонил или отозвал используемый ключ API.',
        linkHref: 'https://openrouter.ai/settings/keys',
        linkText: '🌐 Открыть openrouter.ai/settings/keys ↗',
        steps: [
          'Откройте <strong>openrouter.ai/settings/keys</strong> по кнопке ниже (работает в РФ без VPN) и войдите в аккаунт.',
          'Нажмите <strong>Create API Key</strong>, задайте любое название и скопируйте ключ вида <code>sk-or-v1-...</code>.',
          'Нажмите <strong>«⚙️ Перейти к вводу ключа в настройках»</strong> ниже — вставьте новый ключ, нажмите <strong>«Проверить»</strong> и <strong>«Сохранить настройки»</strong>.'
        ],
        tip: '💡 Личный ключ, сохранённый только в настройках этого приложения на вашем iPhone, хранится локально и не блокируется. Повторная блокировка (401) происходит только у общих ключей из открытого кода GitHub или при ручном удалении ключа в кабинете.'
      },
      missing_key: {
        title: '🔑 Укажите API-ключ OpenRouter',
        subtitle: 'Для анализа фото, голоса и блюд нужен ваш личный ключ ИИ.',
        linkHref: 'https://openrouter.ai/settings/keys',
        linkText: '🌐 Получить ключ на openrouter.ai/settings/keys ↗',
        steps: [
          'Откройте <strong>openrouter.ai/settings/keys</strong> (без VPN) и создайте бесплатный ключ кнопкой <strong>Create API Key</strong>.',
          'Скопируйте ключ <code>sk-or-v1-...</code> в буфер обмена.',
          'Нажмите кнопку ниже <strong>«⚙️ Перейти к вводу ключа в настройках»</strong>, вставьте ключ, нажмите <strong>«Проверить»</strong> и сохраните.'
        ],
        tip: '💡 Если на новом ключе нет платного баланса, выберите в списке «Модель ИИ» бесплатную <strong>Particle 1 (Бесплатная)</strong>.'
      },
      insufficient_credits: {
        title: '💳 Закончился баланс OpenRouter (402)',
        subtitle: 'На вашем ключе закончились кредиты для выбранной платной модели.',
        linkHref: 'https://openrouter.ai/settings/credits',
        linkText: '🌐 Открыть баланс openrouter.ai/settings/credits ↗',
        steps: [
          'Вариант 1: откройте Настройки по кнопке ниже и переключите <strong>Модель ИИ</strong> на <strong>Particle 1 (Бесплатная)</strong>.',
          'Вариант 2: пополните баланс на <strong>openrouter.ai/settings/credits</strong> или создайте новый ключ на другом аккаунте.'
        ],
        tip: '💡 Переключение на бесплатную модель в настройках занимает 5 секунд и сразу возвращает распознавание в работу.'
      },
      rate_limit: {
        title: '⏳ Лимит запросов OpenRouter (429)',
        subtitle: 'Выбранная модель сейчас перегружена или достигнут лимит в минуту.',
        linkHref: 'https://openrouter.ai/settings/keys',
        linkText: '🌐 Проверить лимиты на openrouter.ai ↗',
        steps: [
          'Подождите 20–30 секунд и попробуйте сфотографировать или отправить блюдо ещё раз.',
          'Либо откройте Настройки и выберите другую модель ИИ (например, <strong>Gemini 2.5 Flash</strong> или <strong>Gemini 2.5 Flash Lite</strong>).'
        ],
        tip: '💡 При наличии личного ключа с небольшим балансом приоритет запросов на OpenRouter выше и ошибки 429 почти не возникают.'
      }
    };

    const g = guides[reason] || guides.invalid_key;
    if (titleEl) titleEl.textContent = g.title;
    if (subtitleEl) subtitleEl.textContent = g.subtitle;
    if (rawCodeEl) {
      rawCodeEl.textContent = rawError ? `Детали: ${rawError}` : '';
      rawCodeEl.style.display = rawError ? 'block' : 'none';
    }
    if (linkEl) {
      linkEl.href = g.linkHref;
      linkEl.textContent = g.linkText;
    }
    if (stepsEl) {
      stepsEl.innerHTML =
        g.steps.map((text, idx) => `
          <div class="api-guide-step">
            <div class="api-guide-step-num">${idx + 1}</div>
            <div class="api-guide-step-text">${text}</div>
          </div>
        `).join('') +
        (g.tip ? `<div class="api-guide-tip">${g.tip}</div>` : '');
    }

    overlay.classList.add('active');
  }

  closeApiErrorModal() {
    document.getElementById('apiErrorModalOverlay')?.classList.remove('active');
  }

  goToApiKeySettings() {
    this.closeApiErrorModal();
    document.getElementById('voiceModalOverlay')?.classList.remove('active');
    document.getElementById('manualModalOverlay')?.classList.remove('active');
    this.openSettingsModal('🔑 Вставьте ваш ключ OpenRouter ниже, нажмите «Проверить» и сохраните.', true);
  }

  handleAnalysisError(err, prefix = 'Ошибка анализа: ') {
    const fullMsg = err?.message || err?.rawMessage || 'Неизвестная ошибка';

    if (
      err?.isAuthError ||
      err?.errorKind === 'invalid_key' ||
      err?.status === 401 ||
      /user not found|\(401\)|недействителен|отозван/i.test(fullMsg)
    ) {
      this.openApiErrorModal('invalid_key', fullMsg);
      return;
    }

    if (/api-ключ.*не указан|укажите.*ключ/i.test(fullMsg)) {
      this.openApiErrorModal('missing_key', fullMsg);
      return;
    }

    if (err?.errorKind === 'insufficient_credits' || err?.status === 402 || /insufficient credits|кредит/i.test(fullMsg)) {
      this.openApiErrorModal('insufficient_credits', fullMsg);
      return;
    }

    if (err?.errorKind === 'rate_limit' || err?.status === 429 || /rate-?limit|\(429\)/i.test(fullMsg)) {
      this.openApiErrorModal('rate_limit', fullMsg);
      return;
    }

    this.showToast(prefix + fullMsg, true);
  }

  // 1. TRIGGER CAMERA
  triggerPhotoCapture() {
    if (!this.hasValidApiKey()) {
      this.openApiErrorModal('missing_key', 'Ключ OpenRouter ещё не добавлен в настройках.');
      return;
    }
    const input = document.getElementById('cameraInput');
    if (input) {
      input.value = ''; // Reset
      input.click();
    }
  }

  async handleCameraCapture(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    this.showLoadingModal('ИИ распознает блюдо по фото...', 'Сжатие снимка и анализ размера порции, калорий и ХЕ');

    try {
      // 1. Compress image on client
      const processed = await window.NutriCamera.processImageFile(file, 1024, 0.82);

      // 2. Call OpenRouter / Gemini Vision API
      const aiResult = await window.NutriGemini.analyzeFoodImage(processed.base64, processed.mimeType);

      this.closeLoadingModal();

      // 3. Open Verification Modal
      this.openScanVerificationModal({
        ...aiResult,
        photoThumbnail: processed.thumbnailUrl
      });
    } catch (err) {
      this.closeLoadingModal();
      this.handleAnalysisError(err, 'Ошибка: ');
    }
  }

  // 2. VOICE CONTROLLER (Tap-to-start / Tap-to-stop with multi-trigger support & iOS audio fallback)
  triggerVoiceInput() {
    if (!this.hasValidApiKey()) {
      this.openApiErrorModal('missing_key', 'Ключ OpenRouter ещё не добавлен в настройках.');
      return;
    }

    const overlay = document.getElementById('voiceModalOverlay');
    const input = document.getElementById('voiceTranscriptInput');
    const statusLabel = document.getElementById('voiceStatusLabel');
    const micBtn = document.getElementById('voiceMicHeroBtn');
    const submitBtn = document.getElementById('voiceSubmitBtn');

    if (window.NutriVoice.isBusy) {
      window.NutriVoice.abort();
    } else {
      window.NutriVoice.resetSessionText();
    }

    if (input) input.value = '';
    if (statusLabel) statusLabel.textContent = 'Нажмите на микрофон для записи';
    if (micBtn) micBtn.classList.remove('recording', 'processing');
    if (submitBtn) submitBtn.disabled = false;

    overlay.classList.add('active');
  }

  startVoiceSession() {
    const micBtn = document.getElementById('voiceMicHeroBtn');
    const statusLabel = document.getElementById('voiceStatusLabel');
    const input = document.getElementById('voiceTranscriptInput');
    const currentText = input ? input.value : '';

    if (statusLabel) statusLabel.textContent = '⏳ Подключаю микрофон...';
    if (micBtn) micBtn.classList.remove('recording', 'processing');

    const started = window.NutriVoice.start(
      (recognizedText) => {
        if (input) input.value = recognizedText;
      },
      (state, detail) => {
        if (state === 'starting') {
          if (micBtn) micBtn.classList.remove('recording', 'processing');
          if (statusLabel) statusLabel.textContent = '⏳ Подключаю микрофон...';
          return;
        }

        if (state === true || state === 'listening') {
          if (micBtn) {
            micBtn.classList.remove('processing');
            micBtn.classList.add('recording');
          }
          if (statusLabel) {
            statusLabel.textContent =
              detail?.mode === 'recorder'
                ? '🔴 Запись... Нажмите микрофон, чтобы остановить'
                : '🔴 Слушаю вас... Говорите';
          }
          return;
        }

        if (state === 'transcribing') {
          if (micBtn) {
            micBtn.classList.remove('recording');
            micBtn.classList.add('processing');
          }
          if (statusLabel) statusLabel.textContent = '✨ Распознаю речь через ИИ...';
          return;
        }

        if (micBtn) micBtn.classList.remove('recording', 'processing');
        if (statusLabel) {
          const hasText = input && input.value.trim();
          const reason = typeof detail === 'string' ? detail : '';
          if (reason === 'no-speech') {
            statusLabel.textContent = hasText
              ? 'Пауза речи. Нажмите микрофон, чтобы продолжить'
              : 'Речь не услышана. Нажмите на микрофон для записи';
          } else if (reason === 'audio-retry') {
            statusLabel.textContent = 'Микрофон переключен. Нажмите на микрофон еще раз';
          } else if (reason === 'transcribe-error') {
            statusLabel.textContent = hasText
              ? 'Ошибка распознавания. Нажмите микрофон еще раз'
              : 'Не удалось распознать речь. Нажмите микрофон еще раз';
          } else if (reason === 'cancel' || reason === 'abort') {
            statusLabel.textContent = 'Нажмите на микрофон для записи';
          } else {
            statusLabel.textContent = hasText
              ? 'Запись завершена. Нажмите микрофон снова или «Рассчитать блюдо»'
              : 'Нажмите на микрофон для записи';
          }
        }
      },
      (errorMsg) => {
        if (micBtn) micBtn.classList.remove('recording', 'processing');
        if (statusLabel) statusLabel.textContent = errorMsg;
        if (/401|402|429|user not found|недействителен|отозван|api-ключ|insufficient credits/i.test(errorMsg || '')) {
          this.handleAnalysisError({ message: errorMsg });
        } else {
          this.showToast(errorMsg, true);
        }
      },
      currentText
    );

    if (!started && !window.NutriVoice.isTranscribing && statusLabel) {
      if (micBtn) micBtn.classList.remove('recording', 'processing');
      statusLabel.textContent = 'Микрофон недоступен. Нажмите на поле ввода и надиктуйте через клавиатуру iPhone.';
      input?.focus();
    }
  }

  toggleVoiceRecording() {
    if (window.NutriVoice.isTranscribing) {
      return;
    }

    if (window.NutriVoice.isListening || window.NutriVoice.isStarting) {
      // User tapped mic to STOP recording; onStateChange handles UI transition cleanly
      window.NutriVoice.stop();
    } else {
      // User tapped mic to START recording (supports unlimited restarts)
      this.startVoiceSession();
    }
  }

  cancelVoiceRecording() {
    window.NutriVoice.abort();
    const micBtn = document.getElementById('voiceMicHeroBtn');
    const submitBtn = document.getElementById('voiceSubmitBtn');
    if (micBtn) micBtn.classList.remove('recording', 'processing');
    if (submitBtn) submitBtn.disabled = false;
    document.getElementById('voiceModalOverlay')?.classList.remove('active');
  }

  async submitVoiceText() {
    const micBtn = document.getElementById('voiceMicHeroBtn');
    const statusLabel = document.getElementById('voiceStatusLabel');
    const submitBtn = document.getElementById('voiceSubmitBtn');
    const input = document.getElementById('voiceTranscriptInput');

    if (window.NutriVoice.isBusy) {
      if (submitBtn) submitBtn.disabled = true;
      if (statusLabel) statusLabel.textContent = '✨ Завершаю распознавание речи...';
      const res = await window.NutriVoice.finishRecording();
      if (submitBtn) submitBtn.disabled = false;
      if (res && res.cancelled) return;
    }

    if (micBtn) micBtn.classList.remove('recording', 'processing');

    const text = input ? input.value.trim() : '';

    if (!text) {
      this.showToast('Пожалуйста, надиктуйте или введите название блюда', true);
      return;
    }

    // Close voice modal
    document.getElementById('voiceModalOverlay')?.classList.remove('active');

    // Show loading spinner
    this.showLoadingModal('ИИ рассчитывает состав блюда...', `«${text}»`);

    try {
      const aiResult = await window.NutriGemini.analyzeFoodText(text);
      this.closeLoadingModal();
      this.openScanVerificationModal({
        ...aiResult,
        photoThumbnail: null
      });
    } catch (err) {
      this.closeLoadingModal();
      this.handleAnalysisError(err);
    }
  }

  // 3. TRIGGER MANUAL / AI TEXT INPUT
  openManualInputModal(placeholderDesc) {
    const overlay = document.getElementById('manualModalOverlay');
    const inputField = document.getElementById('manualTextInput');
    if (inputField) {
      inputField.value = '';
      if (placeholderDesc) inputField.placeholder = placeholderDesc;
    }
    overlay.classList.add('active');
  }

  closeManualModal() {
    document.getElementById('manualModalOverlay').classList.remove('active');
  }

  async submitManualText() {
    const text = document.getElementById('manualTextInput').value.trim();
    if (!text) return;

    if (!this.hasValidApiKey()) {
      this.closeManualModal();
      this.openApiErrorModal('missing_key', 'Ключ OpenRouter ещё не добавлен в настройках.');
      return;
    }

    this.closeManualModal();
    this.showLoadingModal('ИИ рассчитывает КБЖУ...', `«${text}»`);

    try {
      const aiResult = await window.NutriGemini.analyzeFoodText(text);
      this.closeLoadingModal();
      this.openScanVerificationModal({
        ...aiResult,
        photoThumbnail: null
      });
    } catch (err) {
      this.closeLoadingModal();
      this.handleAnalysisError(err);
    }
  }

  // --- INSULIN & XE CALCULATION HELPERS ---

  getInsulinCalculation(breadUnits, mealType = null) {
    if (!this.settings || this.settings.insulin_enabled === false) {
      return { enabled: false, dose: 0, rawDose: '0', icr: 1.5, periodName: '', step: 1.0, mealType: mealType || 'Обед' };
    }

    const hour = new Date().getHours();
    const effectiveType = mealType || window.NutriStorage.detectMealType();

    let icr = Number(this.settings.icr_lunch) || 1.5;
    let periodName = 'Обед';

    if (effectiveType === 'Завтрак') {
      icr = Number(this.settings.icr_breakfast) || 1.7;
      periodName = 'Завтрак';
    } else if (effectiveType === 'Ужин') {
      icr = Number(this.settings.icr_dinner) || 1.3;
      periodName = 'Ужин';
    } else if (effectiveType === 'Перекус') {
      if (hour >= 5 && hour < 11) {
        icr = Number(this.settings.icr_breakfast) || 1.7;
        periodName = 'Перекус (утро)';
      } else if (hour >= 18 || hour < 5) {
        icr = Number(this.settings.icr_dinner) || 1.3;
        periodName = 'Перекус (вечер)';
      } else {
        icr = Number(this.settings.icr_lunch) || 1.5;
        periodName = 'Перекус (день)';
      }
    }

    const step = Number(this.settings.insulin_step) || 1.0;
    const rawDose = (Number(breadUnits) || 0) * icr;
    // Conservative clinical rounding: half-steps (e.g. X.5) round toward lower unit to reduce hypoglycemia risk
    const roundedDose = Number((Math.floor((rawDose / step) + 0.45) * step).toFixed(1));
    const dose = Number.isInteger(roundedDose) ? roundedDose.toString() : roundedDose.toFixed(1);

    return {
      enabled: true,
      dose,
      rawDose: rawDose.toFixed(1),
      icr,
      periodName,
      step,
      mealType: effectiveType
    };
  }

  toggleScanMealTypePicker() {
    const selector = document.getElementById('scanMealTypeSelector');
    if (!selector) return;
    selector.style.display = selector.style.display === 'none' ? 'grid' : 'none';
  }

  toggleScanManualMacros(forceState = null) {
    const panel = document.getElementById('scanManualMacroFields');
    const btn = document.getElementById('toggleManualMacrosBtn');
    if (!panel) return;

    const shouldOpen = forceState !== null ? Boolean(forceState) : panel.style.display === 'none';
    panel.style.display = shouldOpen ? 'grid' : 'none';
    if (btn) {
      btn.textContent = shouldOpen ? '✕ Скрыть КБЖУ' : '✏️ Изменить КБЖУ';
    }
  }

  syncScanSummaryDisplays() {
    const cal = Math.round(Number(document.getElementById('scanCaloriesInput')?.value) || 0);
    const prot = Math.round((Number(document.getElementById('scanProteinInput')?.value) || 0) * 10) / 10;
    const fat = Math.round((Number(document.getElementById('scanFatInput')?.value) || 0) * 10) / 10;
    const carbs = Math.round((Number(document.getElementById('scanCarbsInput')?.value) || 0) * 10) / 10;

    const calSummary = document.getElementById('scanCaloriesSummary');
    const macroSummary = document.getElementById('scanMacrosSummary');
    if (calSummary) calSummary.textContent = cal.toLocaleString('ru-RU');
    if (macroSummary) macroSummary.textContent = `Б ${prot}г · Ж ${fat}г · У ${carbs}г`;
  }

  selectVerificationMealType(mealType) {
    this.selectedVerificationMealType = mealType;
    document.querySelectorAll('#scanMealTypeSelector .meal-type-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mealType === mealType);
    });
    const triggerLabel = document.getElementById('scanMealTypeTriggerLabel');
    if (triggerLabel) {
      triggerLabel.textContent = `${this.getMealEmoji(mealType)} ${mealType}`;
    }
    const selector = document.getElementById('scanMealTypeSelector');
    if (selector) selector.style.display = 'none';

    const carbs = Math.max(0, Number(document.getElementById('scanCarbsInput')?.value) || 0);
    this.updateVerificationInsulin(carbs);
  }

  updateVerificationInsulin(carbs) {
    const xeRatio = Number(this.settings?.xe_ratio) || 10;
    const xe = Math.round((carbs / xeRatio) * 10) / 10;
    const xeDisplay = document.getElementById('scanBreadUnitsDisplay');
    if (xeDisplay) xeDisplay.textContent = `${xe} ХЕ`;

    // Update recommended XE verdict cleanly in one compact line
    const mealType = this.selectedVerificationMealType || window.NutriStorage.detectMealType();
    const plan = this.getDailyXEPlan(this.todayMeals);
    const mealTargetXE = plan.targetsByType[mealType] ?? 4.0;
    const alreadyInSlot = plan.consumedByType[mealType] || 0;
    const slotRemainingBefore = Number(Math.max(0, mealTargetXE - alreadyInSlot).toFixed(1));
    const projectedDailyTotal = Number((plan.totalConsumedXE + xe).toFixed(1));

    const xeVerdict = document.getElementById('scanXeVerdict');
    if (xeVerdict) {
      xeVerdict.classList.remove('ok', 'warn', 'excess');
      if (projectedDailyTotal > plan.dailyTargetXE + 0.5) {
        xeVerdict.classList.add('excess');
        xeVerdict.textContent = `❗ Перебор дня (${projectedDailyTotal}/${plan.dailyTargetXE} ХЕ)`;
      } else if (alreadyInSlot + xe > mealTargetXE + 0.8) {
        const diff = Number(((alreadyInSlot + xe) - mealTargetXE).toFixed(1));
        xeVerdict.classList.add('warn');
        xeVerdict.textContent = `⚠️ Выше нормы (+${diff} ХЕ)`;
      } else if (xe === 0) {
        xeVerdict.classList.add('ok');
        xeVerdict.textContent = `✓ Безуглеводное блюдо`;
      } else {
        const leftAfter = Math.max(0, Number((slotRemainingBefore - xe).toFixed(1)));
        xeVerdict.classList.add('ok');
        xeVerdict.textContent = leftAfter > 0.2
          ? `✓ В норме (ост. ~${leftAfter} ХЕ)`
          : `✓ В норме приёма`;
      }
    }

    const insulinCard = document.getElementById('scanInsulinCard');
    const insulinInput = document.getElementById('scanInsulinInput');
    const insulinFormula = document.getElementById('scanInsulinFormula');

    if (!this.settings?.insulin_enabled) {
      if (insulinCard) insulinCard.style.display = 'none';
      return;
    }

    if (insulinCard) insulinCard.style.display = 'flex';
    const calc = this.getInsulinCalculation(xe, mealType);
    if (insulinInput) {
      insulinInput.value = calc.dose;
      insulinInput.step = calc.step.toString();
    }
    if (insulinFormula) {
      insulinFormula.textContent = `${calc.periodName} · УК ${calc.icr} · ${xe} ХЕ → ~${calc.dose} ед.`;
    }
  }

  // --- VERIFICATION & EDIT MODAL ---

  formatBreakdownMetaHtml(item, fallbackXeRatio = 10) {
    const cal = Math.round(Number(item.calories) || 0);
    const carbs = Math.round((Number(item.carbs_g) || 0) * 10) / 10;
    const xe = item.bread_units !== undefined && item.bread_units !== null
      ? Number(item.bread_units)
      : Number((carbs / fallbackXeRatio).toFixed(1));

    const parts = [`<span class="bd-cal">${cal} ккал</span>`];
    if (item.protein_g !== undefined && item.protein_g !== null) {
      parts.push(`<span class="bd-prot">Б: ${Math.round((Number(item.protein_g) || 0) * 10) / 10}г</span>`);
    }
    if (item.fat_g !== undefined && item.fat_g !== null) {
      parts.push(`<span class="bd-fat">Ж: ${Math.round((Number(item.fat_g) || 0) * 10) / 10}г</span>`);
    }
    parts.push(`<span class="bd-carbs">У: ${carbs}г</span>`);
    parts.push(`<span class="bd-xe">${xe} ХЕ</span>`);
    return parts.join('<span class="bd-dot">·</span>');
  }

  initVerificationBreakdown(scanData) {
    const xeRatio = Number(this.settings?.xe_ratio) || 10;
    const rawItems = Array.isArray(scanData.breakdown) && scanData.breakdown.length > 0
      ? scanData.breakdown
      : ((Number(scanData.weight_g) > 0 || Number(scanData.calories) > 0)
          ? [{
              item: scanData.dish_name || 'Блюдо',
              weight_g: Number(scanData.weight_g) || 0,
              calories: Number(scanData.calories) || 0,
              protein_g: Number(scanData.protein_g) || 0,
              fat_g: Number(scanData.fat_g) || 0,
              carbs_g: Number(scanData.carbs_g) || 0,
              bread_units: Number(((Number(scanData.carbs_g) || 0) / xeRatio).toFixed(1))
            }]
          : []);

    this.verificationBreakdown = rawItems.map((entry) => {
      const w = Math.max(0, Math.round(Number(entry.weight_g) || 0));
      const baseW = w > 0 ? w : 100;
      const cal = Math.max(0, Number(entry.calories) || 0);
      const prot = Math.max(0, Number(entry.protein_g) || 0);
      const fat = Math.max(0, Number(entry.fat_g) || 0);
      const carbs = Math.max(0, Number(entry.carbs_g) || 0);

      return {
        item: (entry.item || entry.name || 'Продукт').toString().trim() || 'Продукт',
        weight_g: w,
        calories: Math.round(cal),
        protein_g: Math.round(prot * 10) / 10,
        fat_g: Math.round(fat * 10) / 10,
        carbs_g: Math.round(carbs * 10) / 10,
        bread_units: Number((carbs / xeRatio).toFixed(1)),
        caloriesPerGram: cal / baseW,
        proteinPerGram: prot / baseW,
        fatPerGram: fat / baseW,
        carbsPerGram: carbs / baseW
      };
    });

    // Keep breakdown section visible if scan had 2+ items, even if user deletes down to 1 item
    this.showVerificationBreakdownSection = this.verificationBreakdown.length > 1;
    this.renderVerificationBreakdown();
    if (this.verificationBreakdown.length > 0) {
      this.recalculateVerificationFromBreakdown();
    }
  }

  moveCursorToEnd(inputEl) {
    if (!inputEl || typeof inputEl.setSelectionRange !== 'function') return;
    const placeAtEnd = () => {
      try {
        if (document.activeElement !== inputEl) return;
        const len = String(inputEl.value || '').length;
        inputEl.setSelectionRange(len, len);
      } catch (e) {}
    };
    placeAtEnd();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(placeAtEnd);
    }
    setTimeout(placeAtEnd, 0);
    setTimeout(placeAtEnd, 50);
  }

  focusBreakdownWeight(idx, event) {
    const input = document.getElementById(`scanBreakdownWeight_${idx}`);
    if (!input) return;
    if (event && event.target !== input) {
      input.focus();
    }
    this.moveCursorToEnd(input);
  }

  renderVerificationBreakdown() {
    const section = document.getElementById('scanBreakdownSection');
    const list = document.getElementById('scanBreakdownList');
    const countEl = document.getElementById('scanBreakdownCount');
    if (!section || !list) return;

    const items = this.verificationBreakdown || [];
    // Hide single-item breakdown ONLY when dish originally had <= 1 item (avoids duplicate UI on single foods)
    if (items.length === 0 || !this.showVerificationBreakdownSection) {
      section.style.display = 'none';
      list.innerHTML = '';
      return;
    }

    const xeRatio = Number(this.settings?.xe_ratio) || 10;
    const canDelete = items.length > 1;
    section.style.display = 'flex';
    if (countEl) countEl.textContent = String(items.length);

    list.innerHTML = items.map((b, idx) => `
      <div class="breakdown-row">
        <div class="breakdown-row-top">
          <div class="breakdown-item-name">${this.escapeHtml(b.item)}</div>
          <div class="breakdown-row-controls">
            <div class="breakdown-weight-box" onclick="window.app.focusBreakdownWeight(${idx}, event)">
              <input
                type="text"
                inputmode="numeric"
                pattern="[0-9]*"
                class="breakdown-weight-input"
                id="scanBreakdownWeight_${idx}"
                value="${b.weight_g}"
                onfocus="window.app.moveCursorToEnd(this)"
                oninput="window.app.onBreakdownWeightChange(${idx}, this)"
                onblur="window.app.onBreakdownWeightBlur(${idx}, this)"
                aria-label="Вес ${this.escapeHtml(b.item)}"
              />
              <span class="breakdown-weight-unit">г</span>
            </div>
            ${canDelete ? `<button type="button" class="breakdown-remove-btn" onclick="window.app.removeVerificationBreakdownItem(${idx})" title="Убрать продукт">✕</button>` : ''}
          </div>
        </div>
        <div class="breakdown-item-meta" id="scanBreakdownMeta_${idx}">
          ${this.formatBreakdownMetaHtml(b, xeRatio)}
        </div>
      </div>
    `).join('');
  }

  onBreakdownWeightChange(idx, inputElOrVal) {
    const entry = this.verificationBreakdown?.[idx];
    if (!entry) return;

    const isEl = inputElOrVal && typeof inputElOrVal === 'object' && 'value' in inputElOrVal;
    const raw = isEl ? String(inputElOrVal.value || '') : String(inputElOrVal || '');
    const cleaned = raw.replace(/[^\d.,]/g, '').replace(',', '.');
    if (isEl && cleaned !== raw) {
      inputElOrVal.value = cleaned;
    }

    const parsed = cleaned === '' ? 0 : parseFloat(cleaned);
    const newWeight = isNaN(parsed) || parsed < 0 ? 0 : parsed;
    const xeRatio = Number(this.settings?.xe_ratio) || 10;

    entry.weight_g = Math.round(newWeight);
    entry.calories = Math.round(newWeight * entry.caloriesPerGram);
    entry.protein_g = Math.round(newWeight * entry.proteinPerGram * 10) / 10;
    entry.fat_g = Math.round(newWeight * entry.fatPerGram * 10) / 10;
    entry.carbs_g = Math.round(newWeight * entry.carbsPerGram * 10) / 10;
    entry.bread_units = Number((entry.carbs_g / xeRatio).toFixed(1));

    // Update only the row details in place so iOS input focus stays intact while typing
    const metaEl = document.getElementById(`scanBreakdownMeta_${idx}`);
    if (metaEl) {
      metaEl.innerHTML = this.formatBreakdownMetaHtml(entry, xeRatio);
    }

    this.recalculateVerificationFromBreakdown();
  }

  onBreakdownWeightBlur(idx, inputEl) {
    const entry = this.verificationBreakdown?.[idx];
    if (!entry || !inputEl) return;
    inputEl.value = String(entry.weight_g || 0);
  }

  removeVerificationBreakdownItem(idx) {
    if (!this.verificationBreakdown || this.verificationBreakdown.length <= 1) return;
    this.verificationBreakdown.splice(idx, 1);
    this.renderVerificationBreakdown();
    this.recalculateVerificationFromBreakdown();
  }

  recalculateVerificationFromBreakdown(preserveTopWeightInput = false) {
    const items = this.verificationBreakdown || [];
    if (items.length === 0) return;

    const totalWeight = Math.round(items.reduce((s, b) => s + (Number(b.weight_g) || 0), 0));
    const totalCalories = Math.round(items.reduce((s, b) => s + (Number(b.calories) || 0), 0));
    const totalProtein = Math.round(items.reduce((s, b) => s + (Number(b.protein_g) || 0), 0) * 10) / 10;
    const totalFat = Math.round(items.reduce((s, b) => s + (Number(b.fat_g) || 0), 0) * 10) / 10;
    const totalCarbs = Math.round(items.reduce((s, b) => s + (Number(b.carbs_g) || 0), 0) * 10) / 10;

    const weightInput = document.getElementById('scanWeightInput');
    const calInput = document.getElementById('scanCaloriesInput');
    const protInput = document.getElementById('scanProteinInput');
    const fatInput = document.getElementById('scanFatInput');
    const carbsInput = document.getElementById('scanCarbsInput');

    if (weightInput && !preserveTopWeightInput) weightInput.value = totalWeight;
    if (calInput) calInput.value = totalCalories;
    if (protInput) protInput.value = totalProtein;
    if (fatInput) fatInput.value = totalFat;
    if (carbsInput) carbsInput.value = totalCarbs;

    const baseW = totalWeight > 0 ? totalWeight : 1;
    this.baseVerificationData = {
      baseWeight: baseW,
      caloriesPerGram: totalCalories / baseW,
      proteinPerGram: totalProtein / baseW,
      fatPerGram: totalFat / baseW,
      carbsPerGram: totalCarbs / baseW
    };

    this.syncScanSummaryDisplays();
    this.updateVerificationInsulin(totalCarbs);
  }

  getCleanedVerificationBreakdown() {
    const xeRatio = Number(this.settings?.xe_ratio) || 10;
    return (this.verificationBreakdown || []).map((b) => ({
      item: b.item,
      weight_g: Math.max(0, Math.round(Number(b.weight_g) || 0)),
      calories: Math.max(0, Math.round(Number(b.calories) || 0)),
      protein_g: Math.round((Number(b.protein_g) || 0) * 10) / 10,
      fat_g: Math.round((Number(b.fat_g) || 0) * 10) / 10,
      carbs_g: Math.round((Number(b.carbs_g) || 0) * 10) / 10,
      bread_units: Number(((Number(b.carbs_g) || 0) / xeRatio).toFixed(1))
    }));
  }

  onScanWeightChange(newWeightStr) {
    if (!this.baseVerificationData) return;
    const weight = Number(newWeightStr);
    if (isNaN(weight) || weight <= 0) return;

    if (this.verificationBreakdown && this.verificationBreakdown.length > 0) {
      const targetWeight = Math.round(weight);
      const currentSumW = this.verificationBreakdown.reduce((s, b) => s + (Number(b.weight_g) || 0), 0);
      const scaleBase = currentSumW > 0 ? currentSumW : this.baseVerificationData.baseWeight;
      const factor = scaleBase > 0 ? (targetWeight / scaleBase) : 1;
      const xeRatio = Number(this.settings?.xe_ratio) || 10;

      // Scale integer weights and absorb +/-1g rounding drift on the heaviest item so sums always match
      let maxIdx = 0;
      let maxW = -1;
      this.verificationBreakdown.forEach((b, idx) => {
        const w = Math.max(0, Math.round((Number(b.weight_g) || 0) * factor));
        b.weight_g = w;
        if (w > maxW) {
          maxW = w;
          maxIdx = idx;
        }
      });

      const scaledSum = this.verificationBreakdown.reduce((s, b) => s + b.weight_g, 0);
      const drift = targetWeight - scaledSum;
      if (drift !== 0 && this.verificationBreakdown[maxIdx] && this.verificationBreakdown[maxIdx].weight_g + drift >= 0) {
        this.verificationBreakdown[maxIdx].weight_g += drift;
      }

      this.verificationBreakdown.forEach((b) => {
        b.calories = Math.round(b.weight_g * b.caloriesPerGram);
        b.protein_g = Math.round(b.weight_g * b.proteinPerGram * 10) / 10;
        b.fat_g = Math.round(b.weight_g * b.fatPerGram * 10) / 10;
        b.carbs_g = Math.round(b.weight_g * b.carbsPerGram * 10) / 10;
        b.bread_units = Number((b.carbs_g / xeRatio).toFixed(1));
      });

      this.renderVerificationBreakdown();
      this.recalculateVerificationFromBreakdown(true);
      return;
    }

    // Proportionally recalculate when no breakdown array exists
    const newCalories = Math.round(weight * this.baseVerificationData.caloriesPerGram);
    const newProtein = Math.round(weight * this.baseVerificationData.proteinPerGram * 10) / 10;
    const newFat = Math.round(weight * this.baseVerificationData.fatPerGram * 10) / 10;
    const newCarbs = Math.round(weight * this.baseVerificationData.carbsPerGram * 10) / 10;

    const calInput = document.getElementById('scanCaloriesInput');
    const protInput = document.getElementById('scanProteinInput');
    const fatInput = document.getElementById('scanFatInput');
    const carbsInput = document.getElementById('scanCarbsInput');

    if (calInput) calInput.value = newCalories;
    if (protInput) protInput.value = newProtein;
    if (fatInput) fatInput.value = newFat;
    if (carbsInput) carbsInput.value = newCarbs;

    this.syncScanSummaryDisplays();
    this.updateVerificationInsulin(newCarbs);
  }

  onManualMacroChange() {
    const weight = Math.max(1, Number(document.getElementById('scanWeightInput')?.value) || 1);
    const calories = Number(document.getElementById('scanCaloriesInput')?.value) || 0;
    const protein = Number(document.getElementById('scanProteinInput')?.value) || 0;
    const fat = Number(document.getElementById('scanFatInput')?.value) || 0;
    const carbs = Number(document.getElementById('scanCarbsInput')?.value) || 0;

    this.baseVerificationData = {
      baseWeight: weight,
      caloriesPerGram: calories / weight,
      proteinPerGram: protein / weight,
      fatPerGram: fat / weight,
      carbsPerGram: carbs / weight
    };

    this.syncScanSummaryDisplays();
  }

  openScanVerificationModal(scanData) {
    this.tempScanResult = scanData;
    const overlay = document.getElementById('verifyModalOverlay');

    const rawWeight = Number(scanData.weight_g) || 0;
    const initialWeight = rawWeight > 0 ? rawWeight : 100;

    // Cache nutritional density (per gram) for real-time proportional scaling
    this.baseVerificationData = {
      baseWeight: initialWeight,
      caloriesPerGram: (Number(scanData.calories) || 0) / initialWeight,
      proteinPerGram: (Number(scanData.protein_g) || 0) / initialWeight,
      fatPerGram: (Number(scanData.fat_g) || 0) / initialWeight,
      carbsPerGram: (Number(scanData.carbs_g) || 0) / initialWeight
    };

    document.getElementById('scanDishNameInput').value = scanData.dish_name || '';
    document.getElementById('scanWeightInput').value = scanData.weight_g || 0;
    document.getElementById('scanCaloriesInput').value = scanData.calories || 0;
    document.getElementById('scanProteinInput').value = scanData.protein_g || 0;
    document.getElementById('scanFatInput').value = scanData.fat_g || 0;
    document.getElementById('scanCarbsInput').value = scanData.carbs_g || 0;

    this.toggleScanManualMacros(false);
    this.initVerificationBreakdown(scanData);
    this.syncScanSummaryDisplays();

    // Set active meal type pill & update XE/Insulin recommendations dynamically
    const initialMealType = scanData.mealType || window.NutriStorage.detectMealType();
    this.selectVerificationMealType(initialMealType);

    // User Comment field is EMPTY by default per user request, ready for notes
    const commentInput = document.getElementById('scanCommentInput');
    if (commentInput) {
      commentInput.value = '';
    }

    // Photo preview
    const previewContainer = document.getElementById('scanPhotoPreview');
    if (scanData.photoThumbnail) {
      previewContainer.innerHTML = `<img src="${scanData.photoThumbnail}" alt="Фото блюда" style="width:100%;height:150px;object-fit:cover;border-radius:16px;border:1px solid var(--border-color);display:block;" />`;
      previewContainer.style.display = 'block';
    } else {
      previewContainer.style.display = 'none';
      previewContainer.innerHTML = '';
    }

    // Clinical advice comment - displayed in advice box
    const commentBox = document.getElementById('scanCommentBox');
    if (scanData.comment) {
      commentBox.textContent = `💡 ${scanData.comment}`;
      commentBox.style.display = 'block';
    } else {
      commentBox.style.display = 'none';
    }

    overlay.classList.add('active');
  }

  closeVerifyModal() {
    document.getElementById('verifyModalOverlay').classList.remove('active');
    this.tempScanResult = null;
    this.baseVerificationData = null;
    this.verificationBreakdown = [];
    this.showVerificationBreakdownSection = false;
    this.selectedVerificationMealType = null;
  }

  async saveVerifiedMeal() {
    const name = document.getElementById('scanDishNameInput').value.trim() || 'Блюдо';
    const weight_g = Math.max(0, Number(document.getElementById('scanWeightInput').value) || 0);
    const calories = Math.max(0, Number(document.getElementById('scanCaloriesInput').value) || 0);
    const protein = Math.max(0, Number(document.getElementById('scanProteinInput').value) || 0);
    const fat = Math.max(0, Number(document.getElementById('scanFatInput').value) || 0);
    const carbs = Math.max(0, Number(document.getElementById('scanCarbsInput').value) || 0);
    const userComment = document.getElementById('scanCommentInput') ? document.getElementById('scanCommentInput').value.trim() : '';

    const mealType = this.selectedVerificationMealType || window.NutriStorage.detectMealType();
    const xeRatio = Number(this.settings?.xe_ratio) || 10;
    const bread_units = Math.round((carbs / xeRatio) * 10) / 10;
    const insulinCalc = this.getInsulinCalculation(bread_units, mealType);

    const userDoseInput = document.getElementById('scanInsulinInput');
    const userDose = userDoseInput ? Number(userDoseInput.value) : null;
    const finalInsulinDose = (!isNaN(userDose) && userDose !== null && userDose >= 0) ? userDose : (insulinCalc.enabled ? insulinCalc.dose : null);

    const cleanedBreakdown = (this.verificationBreakdown && this.verificationBreakdown.length === 1)
      ? [{
          item: name,
          weight_g: Math.round(weight_g),
          calories: Math.round(calories),
          protein_g: Math.round(protein * 10) / 10,
          fat_g: Math.round(fat * 10) / 10,
          carbs_g: Math.round(carbs * 10) / 10,
          bread_units
        }]
      : this.getCleanedVerificationBreakdown();

    const mealData = {
      date: this.currentDateStr,
      type: mealType,
      name,
      weight_g,
      calories,
      protein,
      fat,
      carbs,
      bread_units,
      insulin_dose: insulinCalc.enabled ? finalInsulinDose : null,
      insulin_icr: insulinCalc.enabled ? insulinCalc.icr : null,
      ai_advice: this.tempScanResult?.comment || '',
      comment: userComment,
      photo: this.tempScanResult?.photoThumbnail || null,
      breakdown: cleanedBreakdown
    };

    await window.NutriStorage.addMeal(mealData);
    this.closeVerifyModal();
    await this.refreshData();
    this.showToast('✅ Блюдо добавлено в дневник!');
  }

  // --- MEAL DETAIL / EDIT MODAL ---

  normalizeDetailItems(meal, xeRatio = 10) {
    const rawItems = Array.isArray(meal.breakdown) ? meal.breakdown : [];
    const fallbackDish = {
      item: meal.name || 'Блюдо',
      weight_g: Math.max(0, Math.round(Number(meal.weight_g) || 0)),
      calories: Math.max(0, Math.round(Number(meal.calories) || 0)),
      protein_g: Math.max(0, Math.round((Number(meal.protein) || 0) * 10) / 10),
      fat_g: Math.max(0, Math.round((Number(meal.fat) || 0) * 10) / 10),
      carbs_g: Math.max(0, Math.round((Number(meal.carbs) || 0) * 10) / 10),
      bread_units: Number(meal.bread_units) || 0
    };

    const source = rawItems.length > 0 ? rawItems : [fallbackDish];
    const hasProt = source.some((e) => e && e.protein_g !== undefined && e.protein_g !== null);
    const hasFat = source.some((e) => e && e.fat_g !== undefined && e.fat_g !== null);
    const shareBasis = source.reduce((sum, e) => {
      const c = Math.max(0, Number(e?.calories) || 0);
      const w = Math.max(0, Number(e?.weight_g) || 0);
      return sum + (c || w);
    }, 0);

    return source.map((entry) => {
      const w = Math.max(0, Math.round(Number(entry.weight_g) || 0));
      const baseW = w > 0 ? w : 100;
      const cal = Math.max(0, Math.round(Number(entry.calories) || 0));
      const carbs = Math.max(0, Math.round((Number(entry.carbs_g) || 0) * 10) / 10);
      const itemBasis = cal || w;
      const ratio = shareBasis > 0 ? itemBasis / shareBasis : (1 / source.length);

      const prot = hasProt
        ? Math.max(0, Math.round((Number(entry.protein_g) || 0) * 10) / 10)
        : Math.max(0, Math.round(fallbackDish.protein_g * ratio * 10) / 10);
      const fat = hasFat
        ? Math.max(0, Math.round((Number(entry.fat_g) || 0) * 10) / 10)
        : Math.max(0, Math.round(fallbackDish.fat_g * ratio * 10) / 10);

      return {
        item: (entry.item || entry.name || 'Продукт').toString().trim() || 'Продукт',
        weight_g: w,
        calories: cal,
        protein_g: prot,
        fat_g: fat,
        carbs_g: carbs,
        bread_units: Number((carbs / xeRatio).toFixed(1)),
        caloriesPerGram: cal / baseW,
        proteinPerGram: prot / baseW,
        fatPerGram: fat / baseW,
        carbsPerGram: carbs / baseW,
        isNew: false,
        needsAiRecalc: false
      };
    });
  }

  focusDetailWeight(idx, event) {
    const input = document.getElementById(`detailBreakdownWeight_${idx}`);
    if (!input) return;
    if (event && event.target !== input) {
      input.focus();
    }
    this.moveCursorToEnd(input);
  }

  formatDetailItemMetaHtml(entry, xeRatio) {
    if (entry.isNew || entry.needsAiRecalc) {
      return '<span style="color:var(--color-protein);font-weight:600;">✨ Нажмите «Пересчитать через ИИ» или «Сохранить»</span>';
    }
    return this.formatBreakdownMetaHtml(entry, xeRatio);
  }

  renderDetailBreakdown() {
    const section = document.getElementById('detailMealBreakdownSection');
    const list = document.getElementById('detailMealBreakdownList');
    const countEl = document.getElementById('detailMealBreakdownCount');
    if (!section || !list) return;

    const items = this.detailEditItems || [];
    const xeRatio = Number(this.settings?.xe_ratio) || 10;
    const canDelete = items.length > 1;

    section.style.display = 'flex';
    if (countEl) countEl.textContent = String(items.length);

    list.innerHTML = items.map((b, idx) => `
      <div class="breakdown-row ${b.isNew || b.needsAiRecalc ? 'is-new-ingredient' : ''}">
        <div class="breakdown-row-top">
          <input
            type="text"
            class="breakdown-name-input"
            id="detailBreakdownName_${idx}"
            value="${this.escapeHtml(b.item)}"
            placeholder="Ингредиент (напр. сметана 15%)"
            oninput="window.app.onDetailItemNameChange(${idx}, this)"
            aria-label="Название ингредиента"
          />
          <div class="breakdown-row-controls">
            <div class="breakdown-weight-box" onclick="window.app.focusDetailWeight(${idx}, event)">
              <input
                type="text"
                inputmode="numeric"
                pattern="[0-9]*"
                class="breakdown-weight-input"
                id="detailBreakdownWeight_${idx}"
                value="${b.weight_g === '' ? '' : b.weight_g}"
                placeholder="г"
                onfocus="window.app.moveCursorToEnd(this)"
                oninput="window.app.onDetailWeightChange(${idx}, this)"
                onblur="window.app.onDetailWeightBlur(${idx}, this)"
                aria-label="Вес ${this.escapeHtml(b.item || 'ингредиента')}"
              />
              <span class="breakdown-weight-unit">г</span>
            </div>
            ${canDelete ? `<button type="button" class="breakdown-remove-btn" onclick="window.app.removeDetailIngredientRow(${idx})" title="Убрать ингредиент">✕</button>` : ''}
          </div>
        </div>
        <div class="breakdown-item-meta" id="detailBreakdownMeta_${idx}">
          ${this.formatDetailItemMetaHtml(b, xeRatio)}
        </div>
      </div>
    `).join('');

    this.updateDetailActionButtons();
  }

  addDetailIngredientRow() {
    if (!Array.isArray(this.detailEditItems)) this.detailEditItems = [];
    this.detailEditItems.push({
      item: '',
      weight_g: '',
      calories: 0,
      protein_g: 0,
      fat_g: 0,
      carbs_g: 0,
      bread_units: 0,
      caloriesPerGram: 0,
      proteinPerGram: 0,
      fatPerGram: 0,
      carbsPerGram: 0,
      isNew: true,
      needsAiRecalc: true
    });
    this.detailHasChanges = true;
    this.renderDetailBreakdown();

    const newIdx = this.detailEditItems.length - 1;
    const nameInput = document.getElementById(`detailBreakdownName_${newIdx}`);
    if (nameInput) {
      setTimeout(() => {
        try {
          nameInput.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          nameInput.focus();
        } catch (e) {}
      }, 40);
    }
  }

  onDetailItemNameChange(idx, inputEl) {
    const entry = this.detailEditItems?.[idx];
    if (!entry) return;

    const val = inputEl ? String(inputEl.value || '') : '';
    if (val !== entry.item) {
      entry.item = val;
      entry.needsAiRecalc = true;
      this.detailHasChanges = true;
      const metaEl = document.getElementById(`detailBreakdownMeta_${idx}`);
      if (metaEl) {
        metaEl.innerHTML = this.formatDetailItemMetaHtml(entry, Number(this.settings?.xe_ratio) || 10);
      }
      const rowEl = metaEl?.closest('.breakdown-row');
      if (rowEl) rowEl.classList.add('is-new-ingredient');
      this.updateDetailActionButtons();
    }
  }

  onDetailWeightChange(idx, inputEl) {
    const entry = this.detailEditItems?.[idx];
    if (!entry) return;

    const raw = inputEl ? String(inputEl.value || '') : '';
    const cleaned = raw.replace(/[^\d.,]/g, '').replace(',', '.');
    if (inputEl && cleaned !== raw) {
      inputEl.value = cleaned;
    }

    const parsed = cleaned === '' ? 0 : parseFloat(cleaned);
    const newWeight = isNaN(parsed) || parsed < 0 ? 0 : Math.round(parsed);
    const xeRatio = Number(this.settings?.xe_ratio) || 10;
    this.detailHasChanges = true;

    if (entry.isNew || entry.needsAiRecalc) {
      entry.weight_g = cleaned === '' ? '' : newWeight;
      this.updateDetailActionButtons();
      return;
    }

    entry.weight_g = newWeight;
    entry.calories = Math.round(newWeight * entry.caloriesPerGram);
    entry.protein_g = Math.round(newWeight * entry.proteinPerGram * 10) / 10;
    entry.fat_g = Math.round(newWeight * entry.fatPerGram * 10) / 10;
    entry.carbs_g = Math.round(newWeight * entry.carbsPerGram * 10) / 10;
    entry.bread_units = Number((entry.carbs_g / xeRatio).toFixed(1));

    const metaEl = document.getElementById(`detailBreakdownMeta_${idx}`);
    if (metaEl) {
      metaEl.innerHTML = this.formatDetailItemMetaHtml(entry, xeRatio);
    }

    this.syncDetailSummaryDisplays();
  }

  onDetailWeightBlur(idx, inputEl) {
    const entry = this.detailEditItems?.[idx];
    if (!entry || !inputEl) return;
    if (!entry.isNew && !entry.needsAiRecalc) {
      inputEl.value = String(entry.weight_g || 0);
    }
  }

  removeDetailIngredientRow(idx) {
    if (!this.detailEditItems || this.detailEditItems.length <= 1) return;
    this.detailEditItems.splice(idx, 1);
    this.detailHasChanges = true;
    this.renderDetailBreakdown();
    this.syncDetailSummaryDisplays();
  }

  hasPendingDetailAiRecalc() {
    return (this.detailEditItems || []).some(
      (b) => (b.isNew || b.needsAiRecalc) && (String(b.item || '').trim().length > 0 || Number(b.weight_g) > 0)
    );
  }

  updateDetailActionButtons() {
    const recalcBtn = document.getElementById('detailAiRecalcBtn');
    const saveBtn = document.getElementById('detailMealSaveBtn');
    const pendingAi = this.hasPendingDetailAiRecalc();

    if (recalcBtn) {
      recalcBtn.style.display = pendingAi ? 'block' : 'none';
    }
    if (saveBtn) {
      saveBtn.textContent = pendingAi ? '⚡ Пересчитать ИИ и сохранить' : '💾 Сохранить изменения';
    }
  }

  getDetailCalculatedTotals() {
    const meal = this.currentMealToEdit;
    const xeRatio = Number(this.settings?.xe_ratio) || 10;
    const known = (this.detailEditItems || []).filter((b) => !b.isNew && !b.needsAiRecalc);

    if (known.length === 0 && meal) {
      return {
        weight_g: Math.max(0, Math.round(Number(meal.weight_g) || 0)),
        calories: Math.max(0, Math.round(Number(meal.calories) || 0)),
        protein: Math.max(0, Math.round((Number(meal.protein) || 0) * 10) / 10),
        fat: Math.max(0, Math.round((Number(meal.fat) || 0) * 10) / 10),
        carbs: Math.max(0, Math.round((Number(meal.carbs) || 0) * 10) / 10),
        bread_units: Number(meal.bread_units) || 0
      };
    }

    const weight_g = Math.round(known.reduce((s, b) => s + (Number(b.weight_g) || 0), 0));
    const calories = Math.round(known.reduce((s, b) => s + (Number(b.calories) || 0), 0));
    const protein = Math.round(known.reduce((s, b) => s + (Number(b.protein_g) || 0), 0) * 10) / 10;
    const fat = Math.round(known.reduce((s, b) => s + (Number(b.fat_g) || 0), 0) * 10) / 10;
    const carbs = Math.round(known.reduce((s, b) => s + (Number(b.carbs_g) || 0), 0) * 10) / 10;
    const bread_units = Number((carbs / xeRatio).toFixed(1));

    return { weight_g, calories, protein, fat, carbs, bread_units };
  }

  syncDetailSummaryDisplays() {
    const meal = this.currentMealToEdit;
    if (!meal) return;

    const totals = this.getDetailCalculatedTotals();
    document.getElementById('detailMealMeta').textContent = `${meal.type} · ${meal.time} · ${totals.weight_g}г`;
    document.getElementById('detailMealCalories').textContent = `${totals.calories} ккал`;
    document.getElementById('detailMealXE').textContent = `${totals.bread_units} ХЕ`;
    document.getElementById('detailMealProtein').textContent = `${totals.protein}г`;
    document.getElementById('detailMealFat').textContent = `${totals.fat}г`;
    document.getElementById('detailMealCarbs').textContent = `${totals.carbs}г`;

    const insulinRow = document.getElementById('detailMealInsulinRow');
    const insulinVal = document.getElementById('detailMealInsulinVal');
    const insulinEnabled = this.settings?.insulin_enabled === true;
    if (insulinEnabled) {
      const calc = this.getInsulinCalculation(totals.bread_units, meal.type);
      if (insulinVal) insulinVal.textContent = `${calc.dose} ед. (УК: ${calc.icr})`;
      if (insulinRow) insulinRow.style.display = 'flex';
    } else if (insulinRow) {
      insulinRow.style.display = 'none';
    }
  }

  updateDetailAdviceBox(rawAdvice) {
    const adviceBox = document.getElementById('detailMealAdviceBox');
    if (!adviceBox) return;
    const insulinEnabled = this.settings?.insulin_enabled === true;
    let adviceText = rawAdvice || '';
    if (!insulinEnabled && adviceText) {
      adviceText = (adviceText.match(/[^.!?]+[.!?]*/g) || [])
        .filter((s) => !/(инсулин|болюс|углеводн\w*\s+коэффициент)/i.test(s))
        .map((s) => s.trim())
        .filter(Boolean)
        .join(' ');
    }
    if (adviceText) {
      adviceBox.textContent = `💡 Подсказка ИИ: ${adviceText}`;
      adviceBox.style.display = 'block';
    } else {
      adviceBox.style.display = 'none';
    }
  }

  async openMealDetailModal(mealId) {
    const meal = this.todayMeals.find((m) => m.id === mealId) || (await window.NutriStorage.getAllMeals()).find((m) => m.id === mealId);
    if (!meal) return;

    this.currentMealToEdit = meal;
    this.detailHasChanges = false;
    this.detailRecalculatedAdvice = null;
    const overlay = document.getElementById('mealDetailModalOverlay');
    const xeRatio = Number(this.settings?.xe_ratio) || 10;

    const titleElem = document.getElementById('detailMealName');
    if (titleElem) titleElem.textContent = 'Детали блюда';
    const nameInput = document.getElementById('detailMealNameInput');
    if (nameInput) nameInput.value = meal.name || '';

    this.detailEditItems = this.normalizeDetailItems(meal, xeRatio);
    this.renderDetailBreakdown();
    this.syncDetailSummaryDisplays();

    const commentInput = document.getElementById('detailMealCommentInput');
    if (commentInput) {
      commentInput.value = meal.comment || '';
    }

    this.updateDetailAdviceBox(meal.ai_advice || '');

    const photoElem = document.getElementById('detailMealPhoto');
    if (meal.photo) {
      photoElem.src = meal.photo;
      photoElem.style.display = 'block';
    } else {
      photoElem.style.display = 'none';
    }

    overlay.classList.add('active');
  }

  async recalculateDetailMealWithAI(saveAfter = false) {
    if (!this.currentMealToEdit) return;

    if (!this.hasValidApiKey()) {
      this.openApiErrorModal('missing_key', 'Для пересчета добавленных ингредиентов укажите ключ OpenRouter.');
      return;
    }

    const validItems = (this.detailEditItems || []).filter(
      (b) => String(b.item || '').trim().length > 0 || Number(b.weight_g) > 0
    );

    const hasMissingName = validItems.some((b) => String(b.item || '').trim().length === 0);
    if (validItems.length === 0 || hasMissingName) {
      this.showToast('Укажите название добавленного ингредиента', true);
      return;
    }

    const dishNameInput = document.getElementById('detailMealNameInput');
    const currentName = (dishNameInput?.value || this.currentMealToEdit.name || 'Блюдо').trim();

    this.showLoadingModal('ИИ пересчитывает состав...', 'Обновление калорий, БЖУ и ХЕ');

    try {
      const aiResult = await window.NutriGemini.recalculateMealWithIngredients(currentName, validItems);
      this.closeLoadingModal();

      const xeRatio = Number(this.settings?.xe_ratio) || 10;
      if (dishNameInput && aiResult.dish_name) {
        dishNameInput.value = aiResult.dish_name;
      }

      this.detailEditItems = this.normalizeDetailItems(
        {
          name: aiResult.dish_name || currentName,
          weight_g: aiResult.weight_g,
          calories: aiResult.calories,
          protein: aiResult.protein_g,
          fat: aiResult.fat_g,
          carbs: aiResult.carbs_g,
          bread_units: aiResult.bread_units,
          breakdown: aiResult.breakdown
        },
        xeRatio
      );
      this.detailRecalculatedAdvice = aiResult.comment || '';
      this.detailHasChanges = true;

      this.renderDetailBreakdown();
      this.syncDetailSummaryDisplays();
      this.updateDetailAdviceBox(this.detailRecalculatedAdvice);

      if (saveAfter) {
        await this.persistCurrentMealChanges('✅ Блюдо пересчитано и сохранено!');
      } else {
        this.showToast('⚡ Состав и КБЖУ пересчитаны!');
      }
    } catch (err) {
      this.closeLoadingModal();
      this.handleAnalysisError(err);
    }
  }

  async saveCurrentMealChanges() {
    if (!this.currentMealToEdit) return;
    if (this.hasPendingDetailAiRecalc()) {
      await this.recalculateDetailMealWithAI(true);
      return;
    }
    await this.persistCurrentMealChanges('💾 Изменения сохранены!');
  }

  async persistCurrentMealChanges(toastText = '💾 Изменения сохранены!') {
    if (!this.currentMealToEdit) return;
    const xeRatio = Number(this.settings?.xe_ratio) || 10;

    // Drop blank unused "+ Добавить" rows cleanly
    this.detailEditItems = (this.detailEditItems || []).filter(
      (b) => !b.isNew || String(b.item || '').trim().length > 0
    );
    if (this.detailEditItems.length === 0) {
      this.detailEditItems = this.normalizeDetailItems(this.currentMealToEdit, xeRatio);
    }

    const nameInput = document.getElementById('detailMealNameInput');
    const commentInput = document.getElementById('detailMealCommentInput');
    const newName = nameInput ? (nameInput.value.trim() || this.currentMealToEdit.name) : this.currentMealToEdit.name;
    const newComment = commentInput ? commentInput.value.trim() : '';

    const totals = this.getDetailCalculatedTotals();
    const cleanedBreakdown = this.detailEditItems.map((b) => ({
      item: (b.item || 'Продукт').trim(),
      weight_g: Math.max(0, Math.round(Number(b.weight_g) || 0)),
      calories: Math.max(0, Math.round(Number(b.calories) || 0)),
      protein_g: Math.round((Number(b.protein_g) || 0) * 10) / 10,
      fat_g: Math.round((Number(b.fat_g) || 0) * 10) / 10,
      carbs_g: Math.round((Number(b.carbs_g) || 0) * 10) / 10,
      bread_units: Number(((Number(b.carbs_g) || 0) / xeRatio).toFixed(1))
    }));

    const insulinEnabled = this.settings?.insulin_enabled === true;
    const insulinCalc = insulinEnabled ? this.getInsulinCalculation(totals.bread_units, this.currentMealToEdit.type) : null;

    const updates = {
      name: newName,
      weight_g: totals.weight_g,
      calories: totals.calories,
      protein: totals.protein,
      fat: totals.fat,
      carbs: totals.carbs,
      bread_units: totals.bread_units,
      breakdown: cleanedBreakdown,
      comment: newComment
    };

    if (this.detailRecalculatedAdvice !== null) {
      updates.ai_advice = this.detailRecalculatedAdvice;
    }
    if (insulinCalc) {
      updates.insulin_dose = Number(insulinCalc.dose);
      updates.insulin_icr = insulinCalc.icr;
    }

    const updated = await window.NutriStorage.updateMeal(this.currentMealToEdit.id, updates);
    this.currentMealToEdit = updated;
    this.detailHasChanges = false;
    this.renderDetailBreakdown();
    this.syncDetailSummaryDisplays();

    await this.refreshData();
    if (document.getElementById('historyModalOverlay').classList.contains('active')) {
      await this.onHistorySearch();
    }
    this.showToast(toastText);
  }

  closeMealDetailModal() {
    document.getElementById('mealDetailModalOverlay').classList.remove('active');
    this.currentMealToEdit = null;
    this.detailEditItems = [];
    this.detailHasChanges = false;
    this.detailRecalculatedAdvice = null;
  }

  async deleteCurrentMeal() {
    if (!this.currentMealToEdit) return;
    if (confirm(`Удалить «${this.currentMealToEdit.name}» из дневника?`)) {
      await window.NutriStorage.deleteMeal(this.currentMealToEdit.id);
      this.closeMealDetailModal();
      await this.refreshData();
      if (document.getElementById('historyModalOverlay').classList.contains('active')) {
        await this.onHistorySearch();
      }
      this.showToast('Блюдо удалено.');
    }
  }

  // --- SETTINGS / PROFILE MODAL ---

  async openSettingsModal(noticeMsg, openAdvanced = false) {
    const overlay = document.getElementById('settingsModalOverlay');
    const settings = await window.NutriStorage.getSettings();
    this.settings = settings;

    // Profile fields
    document.getElementById('settingUserName').value = settings.user_name || '';
    const genderInput = document.getElementById('settingUserGender');
    if (genderInput) genderInput.value = settings.user_gender || 'male';
    const ageInput = document.getElementById('settingUserAge');
    if (ageInput) ageInput.value = settings.user_age || 35;
    document.getElementById('settingUserHeight').value = settings.user_height || '';
    document.getElementById('settingUserWeight').value = settings.user_weight || '';
    this.applyTheme(settings.theme || 'dark');

    // Calories & Targets
    document.getElementById('settingTargetCalories').value = settings.target_calories || 2100;
    document.getElementById('settingTargetProtein').value = settings.target_protein || 140;
    document.getElementById('settingTargetFat').value = settings.target_fat || 70;
    document.getElementById('settingTargetCarbs').value = settings.target_carbs || 220;
    document.getElementById('settingXeRatio').value = settings.xe_ratio || 10;

    // OpenRouter fields
    const keyInput = document.getElementById('settingOpenRouterKey');
    if (keyInput) keyInput.value = settings.openrouter_api_key || '';
    const modelInput = document.getElementById('settingOpenRouterModel');
    if (modelInput) modelInput.value = settings.openrouter_model || 'google/gemini-2.5-flash-lite';

    // Insulin settings
    const insulinEnabledCheckbox = document.getElementById('settingInsulinEnabled');
    if (insulinEnabledCheckbox) insulinEnabledCheckbox.checked = settings.insulin_enabled === true;

    const basalInput = document.getElementById('settingBasalInsulin');
    if (basalInput) basalInput.value = settings.basal_insulin || 20;

    const bolusAvgInput = document.getElementById('settingBolusAvg');
    if (bolusAvgInput) bolusAvgInput.value = settings.bolus_avg || 7;

    const typicalMealInput = document.getElementById('settingTypicalMealXe');
    if (typicalMealInput) typicalMealInput.value = settings.typical_meal_xe || 4.8;

    const dailyInsulinInput = document.getElementById('settingDailyInsulin');
    if (dailyInsulinInput) dailyInsulinInput.value = settings.total_daily_insulin || 41;

    const icrBreakfastInput = document.getElementById('settingIcrBreakfast');
    if (icrBreakfastInput) icrBreakfastInput.value = settings.icr_breakfast ?? 1.7;

    const icrLunchInput = document.getElementById('settingIcrLunch');
    if (icrLunchInput) icrLunchInput.value = settings.icr_lunch ?? 1.5;

    const icrDinnerInput = document.getElementById('settingIcrDinner');
    if (icrDinnerInput) icrDinnerInput.value = settings.icr_dinner ?? 1.3;

    const insulinStepInput = document.getElementById('settingInsulinStep');
    if (insulinStepInput) {
      const currentStep = Number(settings.insulin_step);
      insulinStepInput.value = (currentStep === 0.5) ? '0.5' : '1';
    }

    const noticeBox = document.getElementById('settingsNoticeBox');
    if (noticeMsg) {
      noticeBox.textContent = noticeMsg;
      noticeBox.style.display = 'block';
    } else {
      noticeBox.style.display = 'none';
    }

    const advDetails = document.getElementById('settingsAdvancedDetails');
    if (advDetails) {
      advDetails.open = !!openAdvanced;
    }

    this.toggleInsulinSettingsFields();
    this.updateSettingsCalorieCheck();
    overlay.classList.add('active');

    if (openAdvanced && keyInput) {
      setTimeout(() => {
        try {
          keyInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          keyInput.focus();
        } catch (e) {}
      }, 220);
    }
  }

  toggleInsulinSettingsFields() {
    const checkbox = document.getElementById('settingInsulinEnabled');
    const body = document.getElementById('insulinSettingsBody');
    if (body && checkbox) {
      body.style.display = checkbox.checked ? 'flex' : 'none';
    }
  }

  switchProvider(provider) {
    this.currentProvider = 'openrouter';
  }

  onProfileChange() {
    // Optional live feedback hook
  }

  updateSettingsCalorieCheck() {
    const targetCals = Number(document.getElementById('settingTargetCalories')?.value) || 2100;
    const p = Number(document.getElementById('settingTargetProtein')?.value) || 0;
    const f = Number(document.getElementById('settingTargetFat')?.value) || 0;
    const c = Number(document.getElementById('settingTargetCarbs')?.value) || 0;
    const xeRatio = Math.max(5, Number(document.getElementById('settingXeRatio')?.value) || 10);

    const dailyXE = Number((c / xeRatio).toFixed(1));
    const hint = document.getElementById('settingCarbsXeHint');
    if (hint) hint.textContent = `= ${dailyXE} ХЕ/сут`;

    const macroCals = Math.round(p * 4 + f * 9 + c * 4);
    const mismatchBox = document.getElementById('settingsMacroMismatchBox');
    const mismatchText = document.getElementById('settingsMacroMismatchText');
    if (mismatchBox && mismatchText) {
      if (Math.abs(macroCals - targetCals) > 150) {
        const recCarbs = Math.round((targetCals * 0.40) / 4);
        const recXE = Number((recCarbs / xeRatio).toFixed(1));
        mismatchText.innerHTML = `⚠️ Ваши БЖУ дают <strong>${macroCals.toLocaleString('ru-RU')} ккал</strong>, а дневная цель — <strong>${targetCals.toLocaleString('ru-RU')} ккал</strong>. Для ${targetCals} ккал норма ≈ <strong>${recCarbs}г угл. (${recXE} ХЕ)</strong>.`;
        mismatchBox.style.display = 'flex';
      } else {
        mismatchBox.style.display = 'none';
      }
    }
  }

  syncMacrosToCalories() {
    const cals = Math.max(800, Number(document.getElementById('settingTargetCalories')?.value) || 2100);
    const xeRatio = Math.max(5, Number(document.getElementById('settingXeRatio')?.value) || 10);

    // Balanced diabetic macro split: 25% Protein, 34% Fat, ~41% Carbs
    const protein = Math.round((cals * 0.25) / 4);
    const fat = Math.round((cals * 0.34) / 9);
    const carbs = Math.round(Math.max(100, cals - protein * 4 - fat * 9) / 4);
    const dailyXE = Number((carbs / xeRatio).toFixed(1));

    document.getElementById('settingTargetProtein').value = protein;
    document.getElementById('settingTargetFat').value = fat;
    document.getElementById('settingTargetCarbs').value = carbs;

    this.updateSettingsCalorieCheck();
    this.showToast(`✅ БЖУ подогнаны под ${cals} ккал: Углеводы ${carbs}г (${dailyXE} ХЕ/сут)`);
  }

  autoCalculateCalories() {
    const height = Number(document.getElementById('settingUserHeight').value);
    const weight = Number(document.getElementById('settingUserWeight').value);
    const age = Number(document.getElementById('settingUserAge')?.value) || 35;
    const gender = document.getElementById('settingUserGender')?.value || 'male';
    const xeRatio = Math.max(5, Number(document.getElementById('settingXeRatio')?.value) || 10);

    if (!height || !weight || height < 100 || weight < 30) {
      alert('Пожалуйста, укажите корректные рост (см) и вес (кг) для расчета нормы.');
      return;
    }

    // Mifflin-St Jeor equation using age and gender (baseline sedentary/light activity factor 1.35)
    const baseBmr = 10 * weight + 6.25 * height - 5 * age;
    const bmr = gender === 'female' ? baseBmr - 161 : baseBmr + 5;
    const tdee = Math.round(bmr * 1.35);

    const protein = Math.round((tdee * 0.25) / 4);
    const fat = Math.round((tdee * 0.33) / 9);
    const remainingCals = Math.max(400, tdee - (protein * 4 + fat * 9));
    const carbs = Math.round(remainingCals / 4);
    const dailyXE = Number((carbs / xeRatio).toFixed(1));

    document.getElementById('settingTargetCalories').value = tdee;
    document.getElementById('settingTargetProtein').value = protein;
    document.getElementById('settingTargetFat').value = fat;
    document.getElementById('settingTargetCarbs').value = carbs;

    this.updateSettingsCalorieCheck();
    this.showToast(`Норма (${age} лет): ${tdee} ккал (У:${carbs}г = ${dailyXE} ХЕ)`);
  }

  fillTypicalMealFromPlan() {
    const carbs = Number(document.getElementById('settingTargetCarbs')?.value) || 220;
    const xeRatio = Math.max(5, Number(document.getElementById('settingXeRatio')?.value) || 10);
    const dailyXE = carbs / xeRatio;
    // Main meals account for 85% of daily XE (Breakfast 25%, Lunch 35%, Dinner 25%) divided across 3 main meals
    const avgMainMealXE = Math.max(1.5, Number(((dailyXE * 0.85) / 3).toFixed(1)));

    const input = document.getElementById('settingTypicalMealXe');
    if (input) input.value = avgMainMealXE;

    const hint = document.getElementById('regimenCalibrationHint');
    if (hint) {
      hint.textContent = `📊 Средний основной прием при плане ${dailyXE.toFixed(1)} ХЕ/сут = ${avgMainMealXE} ХЕ. Нажмите «Пересчитать УК» для обновления коэффициентов.`;
    }
    this.showToast(`Подставлено из плана: ${avgMainMealXE} ХЕ (при ${dailyXE.toFixed(1)} ХЕ/сут)`);
  }

  autoCalculateICRFromRegimen() {
    const basal = Number(document.getElementById('settingBasalInsulin')?.value) || 20;
    const bolus = Number(document.getElementById('settingBolusAvg')?.value) || 7;
    const typicalMealXe = Math.max(1, Number(document.getElementById('settingTypicalMealXe')?.value) || 4.8);

    if (bolus <= 0) {
      alert('Пожалуйста, укажите вашу среднюю дозу короткого инсулина на прием пищи.');
      return;
    }

    const lunchIcr = Math.max(0.3, Math.round((bolus / typicalMealXe) * 10) / 10);
    // Morning dawn phenomenon / cortisol: ~15% higher resistance
    const breakfastIcr = Math.max(0.3, Math.round((lunchIcr * 1.15) * 10) / 10);
    // Evening: ~13% higher sensitivity
    const dinnerIcr = Math.max(0.3, Math.round((lunchIcr * 0.87) * 10) / 10);

    const bInput = document.getElementById('settingIcrBreakfast');
    const lInput = document.getElementById('settingIcrLunch');
    const dInput = document.getElementById('settingIcrDinner');
    if (bInput) bInput.value = breakfastIcr;
    if (lInput) lInput.value = lunchIcr;
    if (dInput) dInput.value = dinnerIcr;

    const tdd = basal + (bolus * 3);
    const dailyInput = document.getElementById('settingDailyInsulin');
    if (dailyInput) dailyInput.value = tdd;

    const hint = document.getElementById('regimenCalibrationHint');
    if (hint) {
      hint.textContent = `✅ Расчет: ${bolus} ед. ÷ ${typicalMealXe} ХЕ = ${lunchIcr} ед/ХЕ (Утро ${breakfastIcr}, Обед ${lunchIcr}, Ужин ${dinnerIcr})`;
    }

    this.showToast(`✅ УК откалиброваны (${bolus} ед. ÷ ${typicalMealXe} ХЕ): ${breakfastIcr} / ${lunchIcr} / ${dinnerIcr}`);
  }

  autoCalculateICR() {
    this.autoCalculateICRFromRegimen();
  }

  closeSettingsModal() {
    document.getElementById('settingsModalOverlay').classList.remove('active');
  }

  async saveSettings() {
    const user_name = document.getElementById('settingUserName').value.trim();
    const user_gender = document.getElementById('settingUserGender')?.value || 'male';
    const user_age = Math.max(10, Number(document.getElementById('settingUserAge')?.value) || 35);
    const user_height = Number(document.getElementById('settingUserHeight').value) || '';
    const user_weight = Number(document.getElementById('settingUserWeight').value) || '';

    const api_provider = 'openrouter';
    const openrouter_api_key = document.getElementById('settingOpenRouterKey') ? document.getElementById('settingOpenRouterKey').value.trim() : '';
    const openrouter_model = document.getElementById('settingOpenRouterModel') ? document.getElementById('settingOpenRouterModel').value : 'google/gemini-2.5-flash-lite';

    const target_calories = Math.max(500, Number(document.getElementById('settingTargetCalories').value) || 2100);
    const target_protein = Math.max(10, Number(document.getElementById('settingTargetProtein').value) || 140);
    const target_fat = Math.max(5, Number(document.getElementById('settingTargetFat').value) || 70);
    const target_carbs = Math.max(20, Number(document.getElementById('settingTargetCarbs').value) || 220);
    const xe_ratio = Math.max(5, Number(document.getElementById('settingXeRatio').value) || 10);

    const insulin_enabled = document.getElementById('settingInsulinEnabled') ? document.getElementById('settingInsulinEnabled').checked : false;
    const basal_insulin = Number(document.getElementById('settingBasalInsulin')?.value) || 20;
    const bolus_avg = Number(document.getElementById('settingBolusAvg')?.value) || 7;
    const typical_meal_xe = Math.max(1, Number(document.getElementById('settingTypicalMealXe')?.value) || 4.8);
    const total_daily_insulin = Number(document.getElementById('settingDailyInsulin')?.value) || (basal_insulin + bolus_avg * 3);
    const icr_breakfast = Number(document.getElementById('settingIcrBreakfast')?.value) || 1.7;
    const icr_lunch = Number(document.getElementById('settingIcrLunch')?.value) || 1.5;
    const icr_dinner = Number(document.getElementById('settingIcrDinner')?.value) || 1.3;
    const insulin_step = Number(document.getElementById('settingInsulinStep')?.value) || 1.0;

    await window.NutriStorage.saveSettings({
      user_name,
      user_gender,
      user_age,
      user_height,
      user_weight,
      api_provider,
      openrouter_api_key,
      openrouter_model,
      target_calories,
      target_protein,
      target_fat,
      target_carbs,
      xe_ratio,
      insulin_enabled,
      basal_insulin,
      bolus_avg,
      typical_meal_xe,
      total_daily_insulin,
      icr_breakfast,
      icr_lunch,
      icr_dinner,
      insulin_step,
      v25_calibrated: true,
      v27_insulin_toggle_migrated: true
    });

    this.settings = await window.NutriStorage.getSettings();
    this.renderDateHeader();
    this.closeSettingsModal();
    await this.refreshData();
    this.showToast('✅ Профиль и настройки сохранены!');
  }

  async testOpenRouterKey() {
    const key = document.getElementById('settingOpenRouterKey').value.trim();
    if (!key) {
      alert('Пожалуйста, введите API-ключ OpenRouter для проверки.');
      return;
    }

    const testBtn = document.getElementById('testOpenRouterKeyBtn');
    testBtn.textContent = 'Проверка...';
    testBtn.disabled = true;

    try {
      await window.NutriGemini.testOpenRouterKey(key);
      alert('Успешно! OpenRouter работает БЕЗ VPN, ключ валиден.');
    } catch (err) {
      alert(err.message);
    } finally {
      testBtn.textContent = 'Проверить';
      testBtn.disabled = false;
    }
  }

  async exportData() {
    const jsonStr = await window.NutriStorage.exportAll();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nutritrack_backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async clearHistory() {
    if (confirm('Вы уверены, что хотите полностью очистить историю всех приемов пищи? Это действие необратимо.')) {
      await window.NutriStorage.clearAll();
      await this.refreshData();
      this.closeSettingsModal();
      this.showToast('История успешно очищена.');
    }
  }

  async forceHardUpdate() {
    if (confirm('Сбросить кэш и принудительно обновить приложение до последней версии?')) {
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          for (const reg of regs) {
            await reg.unregister();
          }
        }
      } catch (e) {
        console.warn('Cache clear error:', e);
      }
      window.location.reload(true);
    }
  }

  // --- HISTORY & SEARCH CONTROLLER ---

  async openHistoryModal() {
    const overlay = document.getElementById('historyModalOverlay');
    overlay.classList.add('active');
    const input = document.getElementById('historySearchInput');
    if (input) input.value = '';
    await this.onHistorySearch();
  }

  closeHistoryModal() {
    document.getElementById('historyModalOverlay').classList.remove('active');
  }

  setHistoryTypeFilter(type, buttonElem) {
    this.historyTypeFilter = type;
    document.querySelectorAll('#historyTypeFilters .filter-chip').forEach((btn) => btn.classList.remove('active'));
    if (buttonElem) buttonElem.classList.add('active');
    this.onHistorySearch();
  }

  setHistoryPeriodFilter(period, buttonElem) {
    this.historyPeriodFilter = period;
    document.querySelectorAll('#historyPeriodFilters .filter-chip').forEach((btn) => btn.classList.remove('active'));
    if (buttonElem) buttonElem.classList.add('active');
    this.onHistorySearch();
  }

  async onHistorySearch() {
    const query = document.getElementById('historySearchInput')?.value || '';
    const meals = await window.NutriStorage.searchHistory({
      query,
      mealType: this.historyTypeFilter,
      period: this.historyPeriodFilter
    });

    const countElem = document.getElementById('historyResultsCount');
    const totalsElem = document.getElementById('historyResultsTotals');
    const container = document.getElementById('historyMealsContainer');

    if (countElem) {
      countElem.textContent = `Найдено: ${meals.length} ${this.declension(meals.length, ['блюдо', 'блюда', 'блюд'])}`;
    }

    let totalCals = 0;
    let totalXE = 0;
    meals.forEach((m) => {
      totalCals += Number(m.calories) || 0;
      totalXE += Number(m.bread_units) || 0;
    });

    if (totalsElem) {
      totalsElem.textContent = `${totalCals.toLocaleString('ru-RU')} ккал · ${totalXE.toFixed(1)} ХЕ`;
    }

    if (!container) return;

    if (meals.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="padding:24px 10px;">
          <div class="empty-state-icon">🔍</div>
          <div class="empty-state-title">Ничего не найдено</div>
          <div class="empty-state-sub">Попробуйте изменить поисковый запрос или сбросить фильтры.</div>
        </div>
      `;
      return;
    }

    // Group meals by date
    const groups = {};
    meals.forEach((m) => {
      const d = m.date || 'Без даты';
      if (!groups[d]) groups[d] = [];
      groups[d].push(m);
    });

    let html = '';
    const sortedDates = Object.keys(groups).sort((a, b) => b.localeCompare(a));

    sortedDates.forEach((dateStr) => {
      const dayMeals = groups[dateStr];
      const dayCals = dayMeals.reduce((sum, item) => sum + (Number(item.calories) || 0), 0);
      const dayXE = dayMeals.reduce((sum, item) => sum + (Number(item.bread_units) || 0), 0).toFixed(1);

      let dateFormatted = this.formatReadableDate(dateStr);

      html += `
        <div class="history-group-header" style="cursor:pointer;" onclick="window.app.jumpToDate('${dateStr}')" title="Открыть этот день в дневнике">
          <span>📅 ${dateFormatted}</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="color:var(--color-calories);">${dayCals} ккал · ${dayXE} ХЕ</span>
            <button type="button" class="date-nav-return-btn" style="padding:2px 8px;font-size:10px;" onclick="event.stopPropagation(); window.app.jumpToDate('${dateStr}')">Перейти ↗</button>
          </div>
        </div>
      `;

      dayMeals.forEach((m) => {
        html += this.renderMealCardHtml(m);
      });
    });

    container.innerHTML = html;
  }

  // --- FEEDBACK & LOADERS ---

  showLoadingModal(title, subtitle) {
    document.getElementById('loadingTitle').textContent = title || 'Обработка...';
    document.getElementById('loadingSubtitle').textContent = subtitle || '';
    document.getElementById('loadingModalOverlay').classList.add('active');
  }

  closeLoadingModal() {
    document.getElementById('loadingModalOverlay').classList.remove('active');
  }

  showToast(message, isError = false, customTitle = null) {
    const toast = document.getElementById('appToast');
    if (!toast) return;

    if (this.toastTimeout) {
      clearTimeout(this.toastTimeout);
      this.toastTimeout = null;
    }

    const iconEl = document.getElementById('toastIcon');
    const titleEl = document.getElementById('toastTitle');
    const messageEl = document.getElementById('toastMessage');

    // Clean up raw HTML if a server returned a web page
    let cleanMessage = String(message || '');
    if (cleanMessage.includes('<!DOCTYPE') || cleanMessage.includes('<html') || cleanMessage.includes('Login Redirect')) {
      cleanMessage = 'Сервер Netlify вернул страницу перенаправления (Login Redirect 401). Если вы включили "Site Protection" в настройках Netlify, снимите его, либо переключитесь на OpenRouter в настройках (⚙️).';
    }

    if (isError) {
      toast.classList.remove('toast-success');
      toast.classList.add('toast-error');
      if (iconEl) iconEl.textContent = '⚠️';
      if (titleEl) titleEl.textContent = customTitle || 'Ошибка анализа';
    } else {
      toast.classList.remove('toast-error');
      toast.classList.add('toast-success');
      if (iconEl) iconEl.textContent = '✅';
      if (titleEl) titleEl.textContent = customTitle || 'Успешно';
    }

    if (messageEl) messageEl.textContent = cleanMessage;
    toast.classList.add('show');

    // For errors: keep for 15 seconds so the user can comfortably read and screenshot!
    // For success notices: keep for 4 seconds.
    const duration = isError ? 15000 : 4000;
    this.toastTimeout = setTimeout(() => {
      this.hideToast();
    }, duration);
  }

  hideToast() {
    if (this.toastTimeout) {
      clearTimeout(this.toastTimeout);
      this.toastTimeout = null;
    }
    const toast = document.getElementById('appToast');
    if (toast) toast.classList.remove('show');
  }
}

// Bootstrap
window.addEventListener('DOMContentLoaded', () => {
  window.app = new NutriApp();
  window.app.init();
});
