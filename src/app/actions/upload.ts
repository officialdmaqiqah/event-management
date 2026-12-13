'use server'

import { createAdminClient } from '@/lib/supabase/server'

// Action ini dipakai form publik, jadi batasi tipe & ukuran file.
// Content-type ditentukan dari ekstensi, bukan dari browser (cegah upload HTML/JS).
const ALLOWED_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
const MAX_SIZE = 10 * 1024 * 1024

export async function uploadFileAction(formData: FormData) {
  try {
    const file = formData.get('file') as File
    const prefix = formData.get('prefix') as string
    
    if (!file) {
      throw new Error("File is missing")
    }

    const ext = (file.name.split('.').pop() || '').toLowerCase()
    const contentType = ALLOWED_TYPES[ext]
    if (!contentType) {
      throw new Error("Tipe file tidak diizinkan. Gunakan PDF, JPG, PNG, DOC, atau DOCX.")
    }
    if (file.size > MAX_SIZE) {
      throw new Error("Ukuran file maksimal 10MB.")
    }
    const safePrefix = (prefix || 'file').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80)

    const supabaseAdmin = createAdminClient()
    const fileName = `${safePrefix}_${Date.now()}.${ext}`
    
    const arrayBuffer = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)
    
    const { data, error } = await supabaseAdmin.storage
      .from('pengajuan_assets')
      .upload(fileName, buffer, {
        contentType,
        upsert: false
      })
      
    if (error) {
      throw new Error(error.message)
    }
    
    const { data: urlData } = supabaseAdmin.storage.from('pengajuan_assets').getPublicUrl(fileName)
    return { url: urlData.publicUrl }
  } catch (error: any) {
    console.error("Upload error:", error)
    return { error: error.message }
  }
}
