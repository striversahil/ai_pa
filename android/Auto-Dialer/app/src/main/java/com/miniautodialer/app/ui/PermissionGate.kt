package com.miniautodialer.app.ui

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.miniautodialer.app.util.RecordingImporter
import kotlinx.coroutines.delay

/**
 * Every runtime permission the app uses is REQUIRED (founder rule 2026-12-05):
 * the app does nothing until all are allowed. Missing any → this gate replaces
 * the whole app and asks again on open, after every answer and on every return
 * to the app. When Android stops showing the dialog (denied twice — the system
 * refuses further prompts, no app can override that) it sends the agent to
 * the app's Settings page with the exact list still missing.
 */
object RequiredPermissions {
    data class Perm(val name: String, val label: String, val why: String)

    fun all(): List<Perm> = buildList {
        add(Perm(Manifest.permission.CALL_PHONE, "Phone calls", "Dial leads from the auto dialer"))
        add(Perm(Manifest.permission.READ_CALL_LOG, "Call log", "Read every call's duration and result"))
        add(Perm(Manifest.permission.READ_PHONE_STATE, "Phone status", "Know when a call is live, so the dialer never cuts it"))
        add(Perm(Manifest.permission.READ_CONTACTS, "Contacts", "Import customers and match recordings"))
        add(Perm(RecordingImporter.audioPermission, "Audio files", "Find and upload call recordings"))
        if (Build.VERSION.SDK_INT >= 33) add(Perm(Manifest.permission.POST_NOTIFICATIONS, "Notifications", "Callback reminders and dialer alerts"))
    }

    fun granted(ctx: Context, name: String) =
        ContextCompat.checkSelfPermission(ctx, name) == PackageManager.PERMISSION_GRANTED

    fun missing(ctx: Context): List<Perm> = all().filterNot { granted(ctx, it.name) }
}

@Composable
fun PermissionGate(content: @Composable () -> Unit) {
    val ctx = LocalContext.current
    val activity = ctx as? Activity
    var tick by remember { mutableIntStateOf(0) }
    // Android no longer shows the dialog for what is still missing: Settings is the only way.
    var blocked by remember { mutableStateOf(false) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        val denied = res.filterValues { !it }.keys
        blocked = activity != null && denied.isNotEmpty() &&
            denied.all { !ActivityCompat.shouldShowRequestPermissionRationale(activity, it) }
        tick++
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { tick++ }
    val missing = remember(tick) { RequiredPermissions.missing(ctx) }

    if (missing.isEmpty()) {
        content()
        return
    }
    // Ask again after every answer and every return. The short delay folds the
    // result + resume pair into ONE prompt (a key change cancels the pending one).
    LaunchedEffect(tick) {
        if (blocked) return@LaunchedEffect
        delay(400)
        launcher.launch(missing.map { it.name }.toTypedArray())
    }
    PermissionScreen(
        missing = missing,
        blocked = blocked,
        onAllow = { launcher.launch(missing.map { it.name }.toTypedArray()) },
        onSettings = {
            ctx.startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", ctx.packageName, null))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        },
    )
}

@Composable
private fun PermissionScreen(
    missing: List<RequiredPermissions.Perm>,
    blocked: Boolean,
    onAllow: () -> Unit,
    onSettings: () -> Unit,
) {
    val ctx = LocalContext.current
    Surface(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).systemBarsPadding().padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Icon(Icons.Filled.Lock, null, tint = Brand, modifier = Modifier.size(48.dp))
            Spacer(Modifier.height(12.dp))
            Text("Allow every permission", fontSize = 20.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Text(
                "The dialer works only when all of these are allowed.",
                fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(16.dp))
            RequiredPermissions.all().forEach { p ->
                val ok = missing.none { it.name == p.name }
                Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        if (ok) Icons.Filled.CheckCircle else Icons.Filled.Cancel, null,
                        tint = if (ok) CallGreen else Color(0xFFDC2626), modifier = Modifier.size(22.dp),
                    )
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(p.label, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Text(p.why, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            Spacer(Modifier.height(20.dp))
            if (blocked) {
                Text(
                    "Android stopped asking. Open Settings → Permissions and allow: " +
                        missing.joinToString(", ") { it.label } + ".",
                    fontSize = 13.sp, textAlign = TextAlign.Center, color = Color(0xFFDC2626),
                )
                Spacer(Modifier.height(12.dp))
                Button(onClick = onSettings, modifier = Modifier.fillMaxWidth()) { Text("Open settings") }
            } else {
                Button(onClick = onAllow, modifier = Modifier.fillMaxWidth()) { Text("Allow") }
                TextButton(onClick = onSettings) { Text("Open settings instead") }
            }
            Spacer(Modifier.height(8.dp))
            TextButton(onClick = { (ctx as? Activity)?.finishAndRemoveTask() }) { Text("Close app") }
        }
    }
}
