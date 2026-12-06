package com.scholar.factbook

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

class MainActivity : ComponentActivity() {
    private val offlineFactStore by lazy { OfflineFactStore(this) }
    private val offlineFactsState = mutableStateOf<List<OfflineFact>>(emptyList())
    private val isOnlineState = mutableStateOf(false)
    private val vercelUrlState = mutableStateOf("")
    private val accessTokenState = mutableStateOf("")
    private val syncingItemIdState = mutableStateOf<String?>(null)
    private val isSyncingAllState = mutableStateOf(false)
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val sharedPref = getSharedPreferences(FactbookApiClient.PREFS_NAME, Context.MODE_PRIVATE)
        vercelUrlState.value = sharedPref.getString(FactbookApiClient.KEY_VERCEL_URL, "") ?: ""
        accessTokenState.value = sharedPref.getString(FactbookApiClient.KEY_ACCESS_TOKEN, "") ?: ""

        offlineFactsState.value = offlineFactStore.getFacts()
        if (offlineFactsState.value.isNotEmpty() && vercelUrlState.value.isNotBlank()) {
            SyncQueueWorker.enqueue(this)
        }
        registerNetworkCallback()

        setContent {
            FactbookTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = Color.Transparent
                ) {
                    MainScreen(
                        vercelUrl = vercelUrlState.value,
                        accessToken = accessTokenState.value,
                        offlineFacts = offlineFactsState.value,
                        isOnline = isOnlineState.value,
                        syncingItemId = syncingItemIdState.value,
                        isSyncingAll = isSyncingAllState.value,
                        onSaveSettings = { url, token ->
                            val cleanUrl = url.trim().removeSuffix("/")
                            val cleanToken = token.trim()
                            sharedPref.edit()
                                .putString(FactbookApiClient.KEY_VERCEL_URL, cleanUrl)
                                .putString(FactbookApiClient.KEY_ACCESS_TOKEN, cleanToken)
                                .apply()
                            vercelUrlState.value = cleanUrl
                            accessTokenState.value = cleanToken
                            Toast.makeText(this, "Workspace Config Saved", Toast.LENGTH_SHORT).show()
                            if (offlineFactsState.value.isNotEmpty() && cleanUrl.isNotBlank()) {
                                SyncQueueWorker.enqueue(this)
                            }
                        },
                        onSubmit = { text, sourceUrl, sourceTitle, contextRemarks, forcedCategory, onComplete ->
                            submitCapture(
                                text = text,
                                sourceUrl = sourceUrl,
                                sourceTitle = sourceTitle,
                                contextRemarks = contextRemarks,
                                forcedCategory = forcedCategory,
                                onComplete = onComplete
                            )
                        },
                        onSyncSingleClick = { fact ->
                            syncSingleFact(fact)
                        },
                        onSyncAllClick = {
                            syncAllFacts()
                        },
                        onDeleteClick = { id ->
                            offlineFactStore.removeFact(id)
                            offlineFactsState.value = offlineFactStore.getFacts()
                            Toast.makeText(this, "Item deleted from queue", Toast.LENGTH_SHORT).show()
                        }
                    )
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        offlineFactsState.value = offlineFactStore.getFacts()
    }

    override fun onDestroy() {
        super.onDestroy()
        unregisterNetworkCallback()
    }

    private fun isNetworkAvailable(): Boolean {
        val connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = connectivityManager.activeNetwork ?: return false
        val activeNetwork = connectivityManager.getNetworkCapabilities(network) ?: return false
        return activeNetwork.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            activeNetwork.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
            activeNetwork.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }

    private fun formatSuccessToast(res: CaptureResponseResult): String {
        val cat = res.category ?: "Ledger"
        val tab = res.matchedTab
        return when {
            tab != null && res.fallbackUsed -> "Synced ($cat → fallback tab: $tab)"
            tab != null -> "Synced → $tab"
            else -> "Synced → $cat"
        }
    }

    private fun submitCapture(
        text: String,
        sourceUrl: String,
        sourceTitle: String,
        contextRemarks: String,
        forcedCategory: String,
        onComplete: (clearForm: Boolean) -> Unit
    ) {
        val cleanUrl = vercelUrlState.value.trim().removeSuffix("/")
        if (cleanUrl.isEmpty() || !cleanUrl.startsWith("http")) {
            Toast.makeText(
                this,
                "Configure a valid Vercel Workspace URL in Settings first.",
                Toast.LENGTH_LONG
            ).show()
            // Never wipe the user's clipping on a configuration error
            onComplete(false)
            return
        }

        val fact = OfflineFact(
            id = UUID.randomUUID().toString(),
            text = text.trim(),
            sourceUrl = sourceUrl.trim(),
            sourceTitle = sourceTitle.trim(),
            context = contextRemarks.trim(),
            forcedCategory = forcedCategory.takeIf { it.isNotBlank() }
        )

        if (!isNetworkAvailable()) {
            offlineFactStore.addFact(fact)
            offlineFactsState.value = offlineFactStore.getFacts()
            SyncQueueWorker.enqueue(this)
            Toast.makeText(
                this,
                "Offline: Queued for automatic sync when online.",
                Toast.LENGTH_LONG
            ).show()
            onComplete(true)
            return
        }

        val token = accessTokenState.value
        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                FactbookApiClient.submitCapture(cleanUrl, token, fact)
            }

            if (result.ok) {
                Toast.makeText(this@MainActivity, formatSuccessToast(result), Toast.LENGTH_LONG).show()
                onComplete(true)
            } else if (result.authFailed) {
                Toast.makeText(
                    this@MainActivity,
                    "Unauthorized: Check Access Token in Settings.",
                    Toast.LENGTH_LONG
                ).show()
                onComplete(false)
            } else {
                offlineFactStore.addFact(fact)
                offlineFactsState.value = offlineFactStore.getFacts()
                SyncQueueWorker.enqueue(this@MainActivity)
                Toast.makeText(
                    this@MainActivity,
                    "Sync error: ${result.errorMessage}. Saved to auto-sync queue.",
                    Toast.LENGTH_LONG
                ).show()
                onComplete(true)
            }
        }
    }

    private fun syncSingleFact(fact: OfflineFact) {
        val cleanUrl = vercelUrlState.value.trim().removeSuffix("/")
        if (cleanUrl.isEmpty() || !cleanUrl.startsWith("http")) {
            Toast.makeText(this, "Set Vercel URL in Settings first", Toast.LENGTH_SHORT).show()
            return
        }
        if (!isOnlineState.value) {
            Toast.makeText(this, "Internet connection unavailable", Toast.LENGTH_SHORT).show()
            return
        }

        syncingItemIdState.value = fact.id
        val token = accessTokenState.value

        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                FactbookApiClient.submitCapture(cleanUrl, token, fact)
            }
            syncingItemIdState.value = null

            if (result.ok) {
                offlineFactStore.removeFact(fact.id)
                offlineFactsState.value = offlineFactStore.getFacts()
                Toast.makeText(this@MainActivity, formatSuccessToast(result), Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(
                    this@MainActivity,
                    "Sync failed: ${result.errorMessage}",
                    Toast.LENGTH_LONG
                ).show()
            }
        }
    }

    private fun syncAllFacts() {
        val cleanUrl = vercelUrlState.value.trim().removeSuffix("/")
        if (cleanUrl.isEmpty() || !cleanUrl.startsWith("http")) {
            Toast.makeText(this, "Set Vercel URL in Settings first", Toast.LENGTH_SHORT).show()
            return
        }
        if (!isOnlineState.value) {
            Toast.makeText(this, "Internet connection unavailable", Toast.LENGTH_SHORT).show()
            return
        }

        val queue = offlineFactStore.getFacts()
        if (queue.isEmpty() || isSyncingAllState.value) return

        isSyncingAllState.value = true
        val token = accessTokenState.value

        lifecycleScope.launch {
            var syncedCount = 0
            var failedCount = 0
            var authError = false

            for (fact in queue) {
                syncingItemIdState.value = fact.id
                val result = withContext(Dispatchers.IO) {
                    FactbookApiClient.submitCapture(cleanUrl, token, fact)
                }
                if (result.ok) {
                    offlineFactStore.removeFact(fact.id)
                    offlineFactsState.value = offlineFactStore.getFacts()
                    syncedCount++
                } else {
                    failedCount++
                    if (result.authFailed) {
                        authError = true
                        break
                    }
                }
            }

            syncingItemIdState.value = null
            isSyncingAllState.value = false

            val summary = when {
                authError -> "Stopped: Invalid Access Token in Settings."
                failedCount == 0 -> "Synced all $syncedCount queued item(s) to Google Docs!"
                else -> "Synced $syncedCount, $failedCount failed (kept in queue)."
            }
            Toast.makeText(this@MainActivity, summary, Toast.LENGTH_LONG).show()
        }
    }

    private fun registerNetworkCallback() {
        val connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        isOnlineState.value = isNetworkAvailable()

        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()

        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                runOnUiThread {
                    isOnlineState.value = true
                    if (offlineFactStore.getFacts().isNotEmpty() && vercelUrlState.value.isNotBlank()) {
                        SyncQueueWorker.enqueue(this@MainActivity)
                    }
                }
            }

            override fun onLost(network: Network) {
                runOnUiThread {
                    isOnlineState.value = isNetworkAvailable()
                }
            }

            override fun onCapabilitiesChanged(
                network: Network,
                networkCapabilities: NetworkCapabilities
            ) {
                val hasInternet =
                    networkCapabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                runOnUiThread {
                    isOnlineState.value = hasInternet
                }
            }
        }

        try {
            connectivityManager.registerNetworkCallback(request, callback)
            networkCallback = callback
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    private fun unregisterNetworkCallback() {
        networkCallback?.let {
            val connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            try {
                connectivityManager.unregisterNetworkCallback(it)
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }
}

@Composable
fun FactbookTheme(content: @Composable () -> Unit) {
    val darkColors = darkColorScheme(
        background = Color(0xFF070814),
        surface = Color(0xFF111322),
        primary = Color(0xFF3B82F6),
        secondary = Color(0xFF06B6D4),
        onBackground = Color(0xFFE2E8F0),
        onSurface = Color(0xFFFAFAFA)
    )
    MaterialTheme(
        colorScheme = darkColors,
        content = content
    )
}

@Composable
fun CategoryDropdownField(
    selectedCategory: String,
    onCategorySelected: (String) -> Unit,
    fieldBackground: Color = Color(0xFF080914)
) {
    var expanded by remember { mutableStateOf(false) }

    Box(modifier = Modifier.fillMaxWidth()) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { expanded = true }
                .border(1.dp, Color(0x1AFFFFFF), RoundedCornerShape(16.dp)),
            color = fieldBackground,
            shape = RoundedCornerShape(16.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 13.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "TARGET CATEGORY",
                        color = Color(0xFF94A3B8),
                        fontSize = 9.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.6.sp
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = selectedCategory.ifBlank { "Auto-Detect Best Fit (Gemini AI)" },
                        color = if (selectedCategory.isBlank()) Color(0xFFCBD5E1) else Color(0xFF60A5FA),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Text(
                    text = "▼",
                    color = Color(0xFF94A3B8),
                    fontSize = 11.sp
                )
            }
        }

        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier
                .background(Color(0xFF13152A))
                .heightIn(max = 320.dp)
        ) {
            DropdownMenuItem(
                text = {
                    Text(
                        "Auto-Detect Best Fit (Gemini AI)",
                        color = Color(0xFF93C5FD),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                },
                onClick = {
                    onCategorySelected("")
                    expanded = false
                }
            )
            FactbookApiClient.PREDEFINED_CATEGORIES.forEach { cat ->
                DropdownMenuItem(
                    text = {
                        Text(
                            cat,
                            color = if (cat == selectedCategory) Color(0xFF60A5FA) else Color.White,
                            fontSize = 13.sp
                        )
                    },
                    onClick = {
                        onCategorySelected(cat)
                        expanded = false
                    }
                )
            }
        }
    }
}

@Composable
fun PulsatingConnectionStatus(isOnline: Boolean) {
    val infiniteTransition = rememberInfiniteTransition(label = "pulse")
    val alpha by infiniteTransition.animateFloat(
        initialValue = 0.4f,
        targetValue = 1.0f,
        animationSpec = infiniteRepeatable(
            animation = tween(1000, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "pulseAlpha"
    )

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier
            .background(
                color = if (isOnline) Color(0x1F10B981) else Color(0x24F59E0B),
                shape = RoundedCornerShape(12.dp)
            )
            .border(
                width = 1.dp,
                color = if (isOnline) Color(0x3310B981) else Color(0x40F59E0B),
                shape = RoundedCornerShape(12.dp)
            )
            .padding(horizontal = 10.dp, vertical = 6.dp)
    ) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .graphicsLayer(alpha = alpha)
                .background(
                    color = if (isOnline) Color(0xFF10B981) else Color(0xFFF59E0B),
                    shape = RoundedCornerShape(4.dp)
                )
        )
        Text(
            text = if (isOnline) "ONLINE" else "OFFLINE",
            color = if (isOnline) Color(0xFF34D399) else Color(0xFFFBBF24),
            fontSize = 9.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            letterSpacing = 0.5.sp
        )
    }
}

@Composable
fun MainScreen(
    vercelUrl: String,
    accessToken: String,
    offlineFacts: List<OfflineFact>,
    isOnline: Boolean,
    syncingItemId: String?,
    isSyncingAll: Boolean,
    onSaveSettings: (String, String) -> Unit,
    onSubmit: (String, String, String, String, String, (Boolean) -> Unit) -> Unit,
    onSyncSingleClick: (OfflineFact) -> Unit,
    onSyncAllClick: () -> Unit,
    onDeleteClick: (String) -> Unit
) {
    var vercelUrlInput by remember(vercelUrl) { mutableStateOf(vercelUrl) }
    var accessTokenInput by remember(accessToken) { mutableStateOf(accessToken) }
    var showToken by remember { mutableStateOf(false) }

    var textInput by remember { mutableStateOf("") }
    var sourceUrlInput by remember { mutableStateOf("") }
    var sourceTitleInput by remember { mutableStateOf("") }
    var contextInput by remember { mutableStateOf("") }
    var selectedCategory by remember { mutableStateOf("") }

    var showSettings by remember { mutableStateOf(vercelUrl.isEmpty() || vercelUrl.contains("your-app")) }
    var isSubmitting by remember { mutableStateOf(false) }

    val deepSpaceGradient = Brush.verticalGradient(
        colors = listOf(Color(0xFF070814), Color(0xFF13152A))
    )

    val cardBg = Color(0xF20F1123)
    val cardBorder = Color(0x26FFFFFF)
    val textInputFieldBg = Color(0xFF080914)
    val focusedBorderColor = Color(0xFF3B82F6)

    val actionButtonGradient = Brush.horizontalGradient(
        colors = listOf(Color(0xFF3B82F6), Color(0xFF8B5CF6))
    )

    val inputColors = OutlinedTextFieldDefaults.colors(
        focusedTextColor = Color.White,
        unfocusedTextColor = Color.White,
        focusedContainerColor = textInputFieldBg,
        unfocusedContainerColor = textInputFieldBg,
        focusedBorderColor = focusedBorderColor,
        unfocusedBorderColor = Color(0x1AFFFFFF),
        cursorColor = focusedBorderColor
    )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(deepSpaceGradient)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 10.dp)
        ) {
            // Branding Header
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 12.dp, bottom = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Scholar's Ledger",
                    color = Color.White,
                    fontWeight = FontWeight.Black,
                    fontSize = 23.sp,
                    letterSpacing = (-0.5).sp
                )

                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    PulsatingConnectionStatus(isOnline = isOnline)

                    Button(
                        onClick = { showSettings = !showSettings },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0x33FFFFFF)),
                        border = BorderStroke(1.dp, Color(0x1AFFFFFF)),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text(
                            text = if (showSettings) "Back" else "Settings",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFFE2E8F0)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                contentAlignment = Alignment.TopCenter
            ) {
                Column(
                    modifier = Modifier
                        .verticalScroll(rememberScrollState())
                        .fillMaxWidth()
                        .padding(bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    // Offline Sync Queue Card
                    if (offlineFacts.isNotEmpty()) {
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.2.dp, Color(0x66F59E0B), RoundedCornerShape(20.dp)),
                            colors = CardDefaults.cardColors(containerColor = Color(0x1AF59E0B)),
                            shape = RoundedCornerShape(20.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(6.dp)
                                                .background(Color(0xFFF59E0B), RoundedCornerShape(3.dp))
                                        )
                                        Text(
                                            text = "OFFLINE QUEUE (${offlineFacts.size})",
                                            color = Color(0xFFFBBF24),
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 10.sp,
                                            fontFamily = FontFamily.Monospace,
                                            letterSpacing = 0.8.sp
                                        )
                                    }

                                    Button(
                                        onClick = onSyncAllClick,
                                        enabled = isOnline && !isSyncingAll && syncingItemId == null,
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = Color(0xFFF59E0B),
                                            disabledContainerColor = Color(0xFF27272A)
                                        ),
                                        shape = RoundedCornerShape(8.dp),
                                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 5.dp)
                                    ) {
                                        if (isSyncingAll) {
                                            CircularProgressIndicator(
                                                modifier = Modifier.size(13.dp),
                                                color = Color.Black,
                                                strokeWidth = 1.8.dp
                                            )
                                        } else {
                                            Text(
                                                "Sync All",
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = Color(0xFF09090B)
                                            )
                                        }
                                    }
                                }

                                Text(
                                    text = "Auto-syncs in background when online, or tap Sync All below.",
                                    color = Color(0xFFCBD5E1),
                                    fontSize = 11.5.sp,
                                    lineHeight = 16.sp
                                )

                                offlineFacts.forEach { fact ->
                                    Card(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .border(1.dp, Color(0x1AFFFFFF), RoundedCornerShape(12.dp)),
                                        colors = CardDefaults.cardColors(containerColor = Color(0xFF0F1123)),
                                        shape = RoundedCornerShape(12.dp)
                                    ) {
                                        Column(
                                            modifier = Modifier.padding(12.dp),
                                            verticalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            Text(
                                                text = fact.text,
                                                color = Color.White,
                                                fontSize = 13.sp,
                                                maxLines = 3,
                                                overflow = TextOverflow.Ellipsis
                                            )

                                            if (!fact.forcedCategory.isNullOrBlank()) {
                                                Text(
                                                    text = "Category: ${fact.forcedCategory}",
                                                    color = Color(0xFF60A5FA),
                                                    fontSize = 10.sp,
                                                    fontFamily = FontFamily.Monospace
                                                )
                                            }

                                            if (fact.sourceTitle.isNotEmpty() || fact.sourceUrl.isNotEmpty()) {
                                                val sourceText = listOfNotNull(
                                                    fact.sourceTitle.takeIf { it.isNotEmpty() },
                                                    fact.sourceUrl.takeIf { it.isNotEmpty() }
                                                ).joinToString(" - ")
                                                Text(
                                                    text = sourceText,
                                                    color = Color(0xFF94A3B8),
                                                    fontSize = 11.sp,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }

                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.End,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                TextButton(
                                                    onClick = { onDeleteClick(fact.id) },
                                                    enabled = !isSyncingAll && syncingItemId != fact.id,
                                                    colors = ButtonDefaults.textButtonColors(
                                                        contentColor = Color(0xFFEF4444)
                                                    )
                                                ) {
                                                    Text("Delete", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                                }

                                                Spacer(modifier = Modifier.width(8.dp))

                                                Button(
                                                    onClick = { onSyncSingleClick(fact) },
                                                    enabled = isOnline && !isSyncingAll && syncingItemId != fact.id,
                                                    colors = ButtonDefaults.buttonColors(
                                                        containerColor = Color(0xFF3B82F6),
                                                        disabledContainerColor = Color(0xFF1E1E26)
                                                    ),
                                                    shape = RoundedCornerShape(8.dp),
                                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                                                ) {
                                                    if (syncingItemId == fact.id) {
                                                        CircularProgressIndicator(
                                                            modifier = Modifier.size(14.dp),
                                                            color = Color.White,
                                                            strokeWidth = 1.5.dp
                                                        )
                                                    } else {
                                                        Text(
                                                            "Sync",
                                                            fontSize = 12.sp,
                                                            fontWeight = FontWeight.Bold,
                                                            color = Color.White
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (showSettings) {
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.2.dp, cardBorder, RoundedCornerShape(20.dp)),
                            colors = CardDefaults.cardColors(containerColor = cardBg),
                            shape = RoundedCornerShape(20.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(18.dp),
                                verticalArrangement = Arrangement.spacedBy(14.dp)
                            ) {
                                Text(
                                    text = "WORKSPACE CONNECTION",
                                    color = Color(0xFF06B6D4),
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    letterSpacing = 1.sp
                                )

                                OutlinedTextField(
                                    value = vercelUrlInput,
                                    onValueChange = { vercelUrlInput = it },
                                    label = { Text("Vercel App Domain Link", color = Color(0xFF94A3B8), fontSize = 12.sp) },
                                    placeholder = { Text("https://factbook-orcin.vercel.app") },
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = true,
                                    shape = RoundedCornerShape(14.dp),
                                    colors = inputColors
                                )

                                OutlinedTextField(
                                    value = accessTokenInput,
                                    onValueChange = { accessTokenInput = it },
                                    label = { Text("Workspace Access Token (Optional)", color = Color(0xFF94A3B8), fontSize = 12.sp) },
                                    placeholder = { Text("Matches server APP_ACCESS_TOKEN") },
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = true,
                                    visualTransformation = if (showToken) VisualTransformation.None else PasswordVisualTransformation(),
                                    trailingIcon = {
                                        TextButton(onClick = { showToken = !showToken }) {
                                            Text(
                                                text = if (showToken) "Hide" else "Show",
                                                fontSize = 11.sp,
                                                color = Color(0xFF94A3B8)
                                            )
                                        }
                                    },
                                    shape = RoundedCornerShape(14.dp),
                                    colors = inputColors
                                )

                                Button(
                                    onClick = {
                                        onSaveSettings(vercelUrlInput, accessTokenInput)
                                        showSettings = false
                                    },
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(14.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent),
                                    contentPadding = PaddingValues()
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .background(actionButtonGradient, RoundedCornerShape(14.dp))
                                            .padding(vertical = 14.dp),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text(
                                            "Save Workspace Config",
                                            fontWeight = FontWeight.Bold,
                                            color = Color.White,
                                            fontSize = 13.sp
                                        )
                                    }
                                }
                            }
                        }
                    } else {
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.2.dp, cardBorder, RoundedCornerShape(20.dp)),
                            colors = CardDefaults.cardColors(containerColor = cardBg),
                            shape = RoundedCornerShape(20.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(18.dp),
                                verticalArrangement = Arrangement.spacedBy(14.dp)
                            ) {
                                Text(
                                    text = "CAPTURE WORKSTATION",
                                    color = Color(0xFF3B82F6),
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    letterSpacing = 1.sp
                                )

                                OutlinedTextField(
                                    value = textInput,
                                    onValueChange = { textInput = it },
                                    label = { Text("Raw Citation Clipping Text", color = Color(0xFF94A3B8), fontSize = 12.sp) },
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .heightIn(min = 120.dp),
                                    maxLines = 8,
                                    shape = RoundedCornerShape(16.dp),
                                    colors = inputColors
                                )

                                CategoryDropdownField(
                                    selectedCategory = selectedCategory,
                                    onCategorySelected = { selectedCategory = it },
                                    fieldBackground = textInputFieldBg
                                )

                                OutlinedTextField(
                                    value = sourceTitleInput,
                                    onValueChange = { sourceTitleInput = it },
                                    label = { Text("Source Publisher / Title", color = Color(0xFF94A3B8), fontSize = 12.sp) },
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = true,
                                    shape = RoundedCornerShape(16.dp),
                                    colors = inputColors
                                )

                                OutlinedTextField(
                                    value = sourceUrlInput,
                                    onValueChange = { sourceUrlInput = it },
                                    label = { Text("Source Web URL (Optional)", color = Color(0xFF94A3B8), fontSize = 12.sp) },
                                    modifier = Modifier.fillMaxWidth(),
                                    singleLine = true,
                                    shape = RoundedCornerShape(16.dp),
                                    colors = inputColors
                                )

                                OutlinedTextField(
                                    value = contextInput,
                                    onValueChange = { contextInput = it },
                                    label = { Text("Study Remarks / Tags (Optional)", color = Color(0xFF94A3B8), fontSize = 12.sp) },
                                    modifier = Modifier.fillMaxWidth(),
                                    maxLines = 3,
                                    shape = RoundedCornerShape(16.dp),
                                    colors = inputColors
                                )

                                Spacer(modifier = Modifier.height(2.dp))

                                Button(
                                    onClick = {
                                        isSubmitting = true
                                        onSubmit(
                                            textInput,
                                            sourceUrlInput,
                                            sourceTitleInput,
                                            contextInput,
                                            selectedCategory
                                        ) { shouldClear ->
                                            isSubmitting = false
                                            if (shouldClear) {
                                                textInput = ""
                                                sourceUrlInput = ""
                                                sourceTitleInput = ""
                                                contextInput = ""
                                                selectedCategory = ""
                                            }
                                        }
                                    },
                                    enabled = textInput.isNotBlank() && !isSubmitting,
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(16.dp),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = Color.Transparent,
                                        disabledContainerColor = Color(0xFF1E1E26)
                                    ),
                                    contentPadding = PaddingValues()
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .background(
                                                brush = if (textInput.isNotBlank()) actionButtonGradient
                                                else Brush.horizontalGradient(listOf(Color(0xFF1E1E26), Color(0xFF1E1E26))),
                                                shape = RoundedCornerShape(16.dp)
                                            )
                                            .padding(vertical = 14.dp),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        if (isSubmitting) {
                                            CircularProgressIndicator(
                                                modifier = Modifier.size(20.dp),
                                                color = Color.White,
                                                strokeWidth = 2.dp
                                            )
                                        } else {
                                            Text(
                                                text = if (isOnline) "Index & Sync to Google Docs" else "Save Offline & Auto-Sync",
                                                fontWeight = FontWeight.Bold,
                                                color = if (textInput.isNotBlank()) Color.White else Color.Gray,
                                                fontSize = 13.sp
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
