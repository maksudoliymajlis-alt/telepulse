import React from 'react';
import { X, Send, CheckCircle2, Zap } from 'lucide-react';
import { translations, Language } from '../locales/translations';

interface PublishGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
}

export const PublishGuideModal: React.FC<PublishGuideModalProps> = ({
  isOpen,
  onClose,
  lang,
}) => {
  if (!isOpen) return null;
  const t = translations[lang];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 dark:bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 text-slate-900 dark:text-white shadow-2xl relative my-8 transition-colors">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Title */}
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-600/20 border border-blue-200 dark:border-blue-500/40 flex items-center justify-center text-blue-600 dark:text-blue-400">
            <Send className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold">{t.guideTitle}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t.guideSubtitle}</p>
          </div>
        </div>

        {/* Content */}
        <div className="space-y-4">
          {/* Method 2 First (Direct publishing via Bot) */}
          <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-slate-950 border border-blue-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30 flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5" />
                  {t.method2Title}
                </span>
              </div>
              <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">1-кликовая отправка</span>
            </div>

            <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900/90 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 mt-2">
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 text-[11px] font-bold">
                  1
                </span>
                <div>{t.method2Step1}</div>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 text-[11px] font-bold">
                  2
                </span>
                <div>{t.method2Step2}</div>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 text-[11px] font-bold">
                  3
                </span>
                <div>{t.method2Step3}</div>
              </div>
            </div>
          </div>

          {/* Method 1: Manual Copy / Share */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-300 mb-2">
              {t.method1Title}
            </div>
            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>{t.method1Step1}</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>{t.method1Step2}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-5 pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
          >
            {lang === 'ru' ? 'Понятно' : 'Tushunarli'}
          </button>
        </div>
      </div>
    </div>
  );
};
