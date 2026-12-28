export interface OutboundWhatsAppDeliveryResult {
  deliveryChannel: 'whatsapp_cloud_api' | 'simulated_preview';
  status: 'delivered' | 'failed';
  errorDetail?: string;
}

export interface WhatsAppCloudStatus {
  configured: boolean;
  accessTokenPresent: boolean;
  phoneNumberIdPresent: boolean;
  webhookVerifyTokenPresent: boolean;
  phoneIdMasked: string | null;
  webhookPath: string;
  apiVersion: string;
}

export function getWhatsAppCloudStatus(): WhatsAppCloudStatus {
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const verifyToken = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
  const phoneIdMasked = phoneNumberId
    ? phoneNumberId.length > 4
      ? `••••${phoneNumberId.slice(-4)}`
      : '••••'
    : null;
  return {
    configured: Boolean(accessToken && phoneNumberId),
    accessTokenPresent: Boolean(accessToken),
    phoneNumberIdPresent: Boolean(phoneNumberId),
    webhookVerifyTokenPresent: Boolean(verifyToken),
    phoneIdMasked,
    webhookPath: '/api/webhooks/whatsapp',
    apiVersion: 'v21.0',
  };
}

/**
 * Sends a text message to a WhatsApp recipient via Meta WhatsApp Cloud API
 * when WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID are configured on the server.
 * Otherwise records a local simulated preview delivery without network errors.
 */
export async function deliverWhatsAppReportMessage(params: {
  recipientPhone: string;
  messageText: string;
}): Promise<OutboundWhatsAppDeliveryResult> {
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const cleanDigits = params.recipientPhone.replace(/\D/g, '');

  if (!cleanDigits || cleanDigits.length < 9 || cleanDigits.length > 15) {
    return {
      deliveryChannel: 'simulated_preview',
      status: 'failed',
      errorDetail: 'رقم واتساب للمستلم غير صالح.',
    };
  }

  if (!accessToken || !phoneNumberId) {
    return {
      deliveryChannel: 'simulated_preview',
      status: 'delivered',
    };
  }

  try {
    const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(
      phoneNumberId
    )}/messages`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanDigits,
        type: 'text',
        text: {
          preview_url: false,
          body: params.messageText,
        },
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return {
        deliveryChannel: 'whatsapp_cloud_api',
        status: 'failed',
        errorDetail: `WhatsApp API ${response.status}: ${errBody.slice(0, 180)}`,
      };
    }

    return {
      deliveryChannel: 'whatsapp_cloud_api',
      status: 'delivered',
    };
  } catch (err) {
    return {
      deliveryChannel: 'whatsapp_cloud_api',
      status: 'failed',
      errorDetail: (err as Error).message,
    };
  }
}
