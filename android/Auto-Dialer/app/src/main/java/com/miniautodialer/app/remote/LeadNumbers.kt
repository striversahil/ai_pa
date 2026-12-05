package com.miniautodialer.app.remote

import android.content.Context
import com.miniautodialer.app.MiniDialerApp
import com.miniautodialer.app.util.PhoneCallState
import com.miniautodialer.app.util.PhoneUtil
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * A lead's other numbers (1.2.7). The queue only dials the queued mobile; the
 * book often has more (the primary contact's second phone, secondary contacts
 * with their designation). Before the call the agent can pick which one to
 * dial; in the disposition they can try the next one. Every attempt is saved
 * with its own disposition and remarks (it shows in the customer's call-log
 * thread); only the LAST attempt settles the lead on the server — the earlier
 * ones go up with `holdQueue` so the lead is not closed or re-queued by them.
 */
object LeadNumbers {
    private val scope get() = MiniDialerApp.instance.appScope
    private val dao get() = MiniDialerApp.db.sync()

    private var leadId: String? = null
    private val _tried = MutableStateFlow<Set<String>>(emptySet())
    /** Number keys (last 10 digits) already dialed for the current lead. */
    val tried: StateFlow<Set<String>> = _tried

    /** The loop picked a lead afresh (first dial, or a retry hours later): nothing tried yet. */
    internal fun newRound() { leadId = null; _tried.value = emptySet() }

    /** [AutoDialer] is dialing [phone] for lead [queueId]. */
    internal fun dialing(queueId: String, phone: String) {
        if (leadId != queueId) { leadId = queueId; _tried.value = emptySet() }
        _tried.value = _tried.value + PhoneUtil.key(phone)
    }

    /** Every number of the lead with its contact person, numbers already dialed for it marked. */
    fun options(item: QueueItem?, tried: Set<String> = _tried.value): List<Option> {
        item ?: return emptyList()
        val done = if (leadId == item.id) tried else emptySet()
        return item.contacts().flatMap { c -> c.phones.map { Option(c, it, PhoneUtil.key(it) in done) } }
    }

    data class Option(val contact: LeadContact, val phone: String, val tried: Boolean)

    /** Countdown: dial this number of the lead now instead of the queued mobile. */
    fun callNow(ctx: Context, phone: String) {
        val s = AutoDialer.state.value as? AutoDialer.State.Countdown ?: return
        AutoDialer.stopLoop()
        newRound()
        scope.launch { AutoDialer.dial(ctx, s.item, phone) }
    }

    /**
     * Disposition: save this attempt with what was picked (else the timer's best
     * guess), keep the lead open, and dial [phone] — another number of the same lead.
     * @return an error to show, or null.
     */
    suspend fun tryNext(ctx: Context, call: AutoDialer.CallInfo, key: String?, remarks: String, callbackAt: Long?, phone: String): String? {
        val item = call.queueId?.let { dao.queueItem(it) } ?: call.queueItem ?: return "This lead is no longer in your queue"
        if (PhoneCallState.inCall(ctx)) return "The phone is still on a call"
        AutoDialer.save(ctx, call, key, remarks, callbackAt, auto = key == null, continueAfter = false, holdQueue = true)
        AutoDialer.dial(ctx, item, phone)
        return null
    }
}
