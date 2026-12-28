import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  MessageCircle,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';

interface WhatsAppCloudStatus {
  configured: boolean;
  accessTokenPresent: boolean;
  phoneNumberIdPresent: boolean;
  webhookVerifyTokenPresent: boolean;
  phoneIdMasked: string | null;
  webhookPath: string;
  apiVersion: string;
}

interface WhatsAppCloudStatusCardProps {
  authHeaders: () => Record<string, string>;
}

export function WhatsAppCloudStatusCard({
  authHeaders,
}: WhatsAppCloudStatusCardProps) {
  const [status, setStatus] = useState<WhatsAppCloudStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [testPhone, setTestPhone] = useState('+966501234567');
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/whatsapp/status', {
        headers: authHeaders(),
      });
      if (res.ok) {
        setStatus((await res.json()) as WhatsAppCloudStatus);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${status?.webhookPath || '/api/webhooks/whatsapp'}`
      : status?.webhookPath || '/api/webhooks/whatsapp';

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setTesting(true);
    setTestFeedback(null);
    try {
      const res = await fetch('/api/whatsapp/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify({ recipientPhone: testPhone }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        deliveryChannel?: string;
        status?: string;
        errorDetail?: string;
        error?: string;
        cloudStatus?: WhatsAppCloudStatus;
      };
      if (data.cloudStatus) setStatus(data.cloudStatus);
      if (!res.ok || data.status === 'failed') {
        setTestFeedback({
          ok: false,
          message: data.errorDetail || data.error || 'فشل إرسال رسالة الاختبار.',
        });
      } else if (data.deliveryChannel === 'whatsapp_cloud_api') {
        setTestFeedback({
          ok: true,
          message: 'تم الإرسال الفعلي عبر Meta WhatsApp Cloud API بنجاح.',
        });
      } else {
        setTestFeedback({
          ok: true,
          message:
            'تم تسجيل رسالة الاختبار في وضع المعاينة المحلية (اضبط متغيرات الخادم للإرسال الفعلي).',
        });
      }
    } finally {
      setTesting(false);
    }
  };

  return (
    <section
      data-testid="whatsapp-cloud-status-card"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            حالة ربط WhatsApp Cloud API ودليل التفعيل
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${
              status?.configured
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
            }`}
          >
            {status?.configured
              ? 'متصل فعلياً (Live Cloud API)'
              : 'وضع المعاينة المحلية (بانتظار الربط)'}
          </span>
          <button
            type="button"
            aria-label="تحديث حالة واتساب"
            onClick={() => void loadStatus()}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Checklist of server-side secrets */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        {[
          {
            label: 'WHATSAPP_ACCESS_TOKEN',
            desc: 'رمز الوصول الدائم من Meta',
            ok: Boolean(status?.accessTokenPresent),
          },
          {
            label: 'WHATSAPP_PHONE_NUMBER_ID',
            desc: status?.phoneIdMasked ? (
              <>
                مضبوط (
                <span dir="ltr" className="font-mono inline-block">
                  {status.phoneIdMasked}
                </span>
                )
              </>
            ) : (
              'معرّف رقم الهاتف التجاري'
            ),
            ok: Boolean(status?.phoneNumberIdPresent),
          },
          {
            label: 'WHATSAPP_VERIFY_TOKEN',
            desc: 'رمز التحقق من الـ Webhook',
            ok: Boolean(status?.webhookVerifyTokenPresent),
          },
        ].map((item) => (
          <div
            key={item.label}
            className={`p-3 rounded-lg border flex items-start gap-2 ${
              item.ok
                ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800'
                : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
            }`}
          >
            {item.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div dir="ltr" className="font-mono text-[11px] font-semibold truncate">
                {item.label}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {item.desc}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Webhook URL + Steps */}
      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
        <div className="font-semibold text-slate-900 dark:text-slate-100">
          خطوات التفعيل الفعلي (Meta Business Platform · {status?.apiVersion || 'v21.0'})
        </div>
        <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-300 leading-relaxed">
          <li>أنشئ تطبيق WhatsApp Business من لوحة مطوري Meta واحصل على Access Token و Phone Number ID.</li>
          <li>أضف المتغيرات الثلاثة أعلاه على الخادم من لوحة الأسرار (Settings &gt; Secrets) دون مشاركتها في الواجهة.</li>
          <li>اضبط رابط Callback URL التالي داخل إعدادات Webhook واشترك في حدث <code className="font-mono">messages</code>:</li>
        </ol>
        <div className="flex items-center gap-2 pt-1">
          <input
            type="text"
            readOnly
            dir="ltr"
            value={webhookUrl}
            className="flex-1 px-3 py-1.5 font-mono text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          />
          <button
            type="button"
            onClick={() => void handleCopyWebhook()}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
          </button>
        </div>
      </div>

      {/* Live Test Send */}
      <form
        onSubmit={handleTestSend}
        className="flex flex-col sm:flex-row gap-2 text-xs pt-1"
      >
        <input
          type="tel"
          dir="ltr"
          required
          value={testPhone}
          onChange={(e) => setTestPhone(e.target.value)}
          placeholder="+9665XXXXXXXX"
          className="flex-1 px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
        />
        <button
          type="submit"
          disabled={testing}
          className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{testing ? 'جارٍ الاختبار...' : 'اختبار إرسال رسالة'}</span>
        </button>
      </form>

      {testFeedback && (
        <div
          role="status"
          className={`p-3 rounded-lg border text-xs ${
            testFeedback.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
          }`}
        >
          {testFeedback.message}
        </div>
      )}
    </section>
  );
}
