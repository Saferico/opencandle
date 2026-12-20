// Two languages, left to right and right to left. Keys live on elements as
// data-i18n="key"; anything without a key stays as written in the markup.

export const STRINGS = {
  en: {
    load: 'Load',
    layout: 'Chart panes',
    candles: 'Candles',
    heikin: 'Heikin Ashi',
    bars: 'OHLC bars',
    renko: 'Renko',
    pnf: 'Point & Figure',
    line: 'Line',
    area: 'Area',
    baseline: 'Baseline',
    tab_indicators: 'Indicators',
    tab_paper: 'Paper',
    tab_trades: 'Trades',
    tab_book: 'Book',
    tab_alerts: 'Alerts',
    tab_watch: 'Watch',
    tab_security: 'Security',
    tab_script: 'Script',
    paper_account: 'Paper account',
    equity: 'Equity',
    cash: 'Cash',
    position: 'Position',
    avg_entry: 'Avg entry',
    unrealised: 'Unrealised',
    realised: 'Realised',
    fees_paid: 'Fees paid',
    net_pnl: 'Net P&L',
    buy: 'Buy',
    sell: 'Sell',
    reset_account: 'Reset account to 10,000',
    trade_log: 'Trade log',
    export_trades: 'Export trades (CSV)',
    order_book: 'Order book',
    price_alerts: 'Price alerts',
    add_alert: 'Add alert',
    add: 'Add',
    compare: 'Compare',
    watchlist: 'Watchlist',
    token_security: 'Token security',
    check_again: 'Check again',
    save_card: 'Save share card',
    custom_indicators: 'Custom indicators',
    add_indicator: 'Add indicator',
    export_drawings: 'Export drawings (JSON)',
    replay_bars: 'Start bar replay',
    replay_ticks: 'Start tick replay',
    replay_hint: 'Replay hides the future so you can trade the past bar by bar.',
    theme: 'Theme',
    language: 'Language',
    shortcuts: 'Keyboard',
    brand_tag: 'paper only',
  },
  ar: {
    load: 'تحميل',
    layout: 'عدد اللوحات',
    candles: 'شموع',
    heikin: 'هيكين آشي',
    bars: 'أعمدة OHLC',
    renko: 'رينكو',
    pnf: 'نقطة وشكل',
    line: 'خط',
    area: 'مساحة',
    baseline: 'خط أساس',
    tab_indicators: 'المؤشرات',
    tab_paper: 'الحساب',
    tab_trades: 'العمليات',
    tab_book: 'العمق',
    tab_alerts: 'التنبيهات',
    tab_watch: 'المتابعة',
    tab_security: 'الأمان',
    tab_script: 'سكربت',
    paper_account: 'حساب تجريبي',
    equity: 'القيمة',
    cash: 'النقد',
    position: 'المركز',
    avg_entry: 'متوسط الدخول',
    unrealised: 'غير محقق',
    realised: 'محقق',
    fees_paid: 'العمولات',
    net_pnl: 'صافي الربح',
    buy: 'شراء',
    sell: 'بيع',
    reset_account: 'تصفير الحساب إلى 10,000',
    trade_log: 'سجل العمليات',
    export_trades: 'تصدير العمليات (CSV)',
    order_book: 'دفتر الأوامر',
    price_alerts: 'تنبيهات السعر',
    add_alert: 'إضافة تنبيه',
    add: 'إضافة',
    compare: 'مقارنة',
    watchlist: 'قائمة المتابعة',
    token_security: 'أمان العملة',
    check_again: 'إعادة الفحص',
    save_card: 'حفظ بطاقة المشاركة',
    custom_indicators: 'مؤشرات مخصصة',
    add_indicator: 'إضافة مؤشر',
    export_drawings: 'تصدير الرسومات (JSON)',
    replay_bars: 'إعادة الشموع',
    replay_ticks: 'إعادة الصفقات',
    replay_hint: 'الإعادة تخفي المستقبل لتربح أو تخسر شمعة بشمعة.',
    theme: 'المظهر',
    language: 'اللغة',
    shortcuts: 'لوحة المفاتيح',
    brand_tag: 'تجريبي فقط',
  },
};

export function t(lang, key) {
  const dict = STRINGS[lang] || STRINGS.en;
  return dict[key] ?? STRINGS.en[key] ?? key;
}

export function applyLanguage(lang) {
  const chosen = STRINGS[lang] ? lang : 'en';
  document.documentElement.lang = chosen;
  document.documentElement.dir = chosen === 'ar' ? 'rtl' : 'ltr';
  document.body.dataset.lang = chosen;
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const text = t(chosen, el.dataset.i18n);
    if (el.dataset.i18nAttr === 'title') el.title = text;
    else if (el.dataset.i18nAttr === 'placeholder') el.placeholder = text;
    else el.textContent = text;
  }
  return chosen;
}
