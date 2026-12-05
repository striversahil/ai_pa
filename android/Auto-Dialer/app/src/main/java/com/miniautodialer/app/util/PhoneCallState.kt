package com.miniautodialer.app.util

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioManager
import android.telecom.TelecomManager
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat

/**
 * Is the phone on a call right now (dialing, ringing out or talking)?
 *
 * The dialer used to guess "the call ended" from the app coming back to the
 * front. That is wrong while a call is live (the agent opens the app, the SIM
 * picker closes, the in-call screen hands focus back), so the disposition
 * opened mid-call and its timer then dialed the next lead over the live call.
 * Every call-ended / dial decision now asks the phone instead.
 *
 * ANY signal saying "on a call" wins (1.2.7): TelecomManager.isInCall covers
 * every SIM, TelephonyManager.callState only the DEFAULT subscription on
 * Android 12+ (a call on the other SIM of a dual-SIM phone read as idle, the
 * disposition opened mid-call and its timer dialed the next lead over it), and
 * the audio mode is the permission-free fallback. Telecom/Telephony need
 * READ_PHONE_STATE; without it they are skipped, never trusted as "idle".
 */
object PhoneCallState {
    fun canRead(ctx: Context) =
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED

    @SuppressLint("MissingPermission") // SecurityException is caught: no permission = signal skipped
    @Suppress("DEPRECATION")
    fun inCall(ctx: Context): Boolean {
        val telecom = try {
            (ctx.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager)?.isInCall
        } catch (_: SecurityException) {
            null
        }
        if (telecom == true) return true
        val telephony = try {
            val tm = ctx.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
            tm?.callState?.let { it != TelephonyManager.CALL_STATE_IDLE }
        } catch (_: SecurityException) {
            null
        }
        if (telephony == true) return true
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        return am?.mode == AudioManager.MODE_IN_CALL || am?.mode == AudioManager.MODE_IN_COMMUNICATION
    }
}
