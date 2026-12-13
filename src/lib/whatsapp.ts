import { createClient, createAdminClient } from "@/lib/supabase/server"

// Implementasi pengiriman WA (server-side saja, BUKAN server action).
// Dipanggil dari route handler / cron / server action yang sudah melakukan cek akses sendiri.

export type NotificationPayload = {
  recipient_name: string
  recipient_whatsapp: string
  message: string
  related_event_request_id?: string
  custom_api_key?: string
  custom_sender_id?: string
}

function formatWhatsAppNumber(phone: string) {
  // Remove all non-numeric characters
  let cleaned = phone.replace(/\D/g, '')
  
  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.substring(1)
  }
  return cleaned
}

export async function sendWhatsAppNotification(payload: NotificationPayload) {
  let logEntry: any = null;
  let supabase: any;
  
  try {
    try {
      supabase = createAdminClient()
    } catch (e) {
      // Fallback if service_role_key is missing
      supabase = createClient()
    }

    let WA_GATEWAY_URL = process.env.WA_GATEWAY_URL || "https://xsender.id/api/send-message"
    let WA_API_KEY = payload.custom_api_key || process.env.WA_API_KEY
    let WA_SENDER_ID = payload.custom_sender_id || process.env.WA_SENDER_ID || ""

    // Fallback: Ambil dari database
    if (!WA_API_KEY) {
      // Prioritaskan config dari akun super_admin (karena disetting via UI)
      const { data: superAdmin } = await supabase
        .from('user_profiles')
        .select('wa_api_key, wa_sender_id')
        .eq('system_role', 'super_admin')
        .limit(1)
        .maybeSingle()
        
      if (superAdmin && superAdmin.wa_api_key) {
        WA_API_KEY = superAdmin.wa_api_key
        WA_SENDER_ID = superAdmin.wa_sender_id || ""
      } else {
        const { data: config, error: configError } = await supabase.rpc('get_wa_config')
        
        if (!configError && config && config.api_key) {
          WA_API_KEY = config.api_key
          if (config.sender) {
            WA_SENDER_ID = config.sender
          }
        }
      }
    }

    const formattedNumber = formatWhatsAppNumber(payload.recipient_whatsapp)

    // 1. Insert into notification_logs as pending
    try {
      const { data, error: logError } = await supabase
        .from("notification_logs")
        .insert({
          recipient_name: payload.recipient_name,
          recipient_whatsapp: formattedNumber,
          channel: "whatsapp",
          message: payload.message,
          status: "pending",
          related_event_request_id: payload.related_event_request_id || null
        })
        .select()
        .single()
        
      if (!logError && data) {
        logEntry = data;
      } else if (logError) {
        console.error("Gagal mencatat log notifikasi (mungkin RLS anon key):", logError)
      }
    } catch (e) {
      console.error("Error saat mencatat log notifikasi:", e)
    }

    // 2. Check if Gateway is configured
    if (!WA_GATEWAY_URL || !WA_API_KEY) {
      // SIMULATED MODE: Gateway not configured
      console.log(`[SIMULATED WA] To: ${formattedNumber} | Message: ${payload.message}`)
      
      if (logEntry) {
        await supabase
          .from("notification_logs")
          .update({ status: "simulated_sent", sent_at: new Date().toISOString() })
          .eq("id", logEntry.id)
      }

      return { success: true, simulated: true }
    }

    // 3. Send via XSender API
    const payloadBody = {
      api_key: WA_API_KEY,
      sender: WA_SENDER_ID,
      number: formattedNumber,
      message: payload.message,
      footer: "MAKT System"
    }

    const response = await fetch(WA_GATEWAY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payloadBody)
    })

    let responseData;
    try {
      responseData = await response.json();
    } catch(e) {
      // Not JSON
    }

    if (!response.ok) {
      const errorText = responseData ? JSON.stringify(responseData) : await response.text().catch(() => '')
      throw new Error(`Gateway Error HTTP ${response.status}: ${errorText}`)
    }

    // XSender returns HTTP 200 even for errors sometimes, check status/success flag if available
    if (responseData && responseData.status === false) {
      throw new Error(`Gateway API Error: ${responseData.msg || JSON.stringify(responseData)}`)
    }

    if (responseData.status) {
      if (logEntry) {
        await supabase
          .from("notification_logs")
          .update({ status: "sent", sent_at: new Date().toISOString() })
          .eq("id", logEntry.id)
      }
      return { success: true, data: responseData }
    } else {
      console.error("API Gateway XSender mengembalikan error:", responseData.msg)
      if (logEntry) {
        await supabase
          .from("notification_logs")
          .update({ status: "failed", error_message: responseData.msg })
          .eq("id", logEntry.id)
      }
      return { success: false, error: responseData.msg }
    }
  } catch (err: any) {
    console.error("WhatsApp Notification Failed:", err)
    
    // Update log status to failed if possible
    if (logEntry && supabase) {
      try {
        await supabase
          .from("notification_logs")
          .update({ status: "failed", error_message: err.message })
          .eq("id", logEntry.id)
      } catch (e) {
        console.error("Gagal update status failed:", e)
      }
    }

    return { success: false, error: err.message }
  }
}
