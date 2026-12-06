package com.scholar.factbook

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

class ShareActivity : ComponentActivity() {
    private val isOnlineState = mutableStateOf(false)
    private val isSubmittingState = mutableStateOf(false)
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val sharedPref = getSharedPreferences(FactbookApiClient.PREFS_NAME, Context.MODE_PRIVATE)
        val savedVercelUrl = sharedPref.getString(FactbookApiClient.KEY_VERCEL_URL, "") ?: ""
        val savedAccessToken = sharedPref.getString(FactbookApiClient.KEY_ACCESS_TOKEN, "") ?: ""

        if (savedVercelUrl.isBlank()) {
            Toast.makeText(
                this,
                "Please open Factbook Capturer first to configure your workspace endpoint.",
                Toast.LENGTH_LONG
            ).show()
            finish()
            return
        }

        var sharedText = ""
        var sharedUrl = ""
        var sharedTitle = ""

        if (intent?.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            val incomingText = intent.getStringExtra(Intent.EXTRA_TEXT) ?: ""
            val incomingSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: ""
            if (incomingText.isNotEmpty()) {
                val parsed = FactbookApiClient.extractUrlAndText(incomingText)
                sharedText = parsed.first
                sharedUrl = parsed.second
                sharedTitle = incomingSubject
            }
        }

        registerNetworkCallback()

        setContent {
            FactbookTheme {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .clickable {
                            // Never cancel mid-upload when tapping outside the card
                            if (!isSubmittingState.value) {
                                finish()
                            }
                        }
                        .padding(16.dp),
                    contentAlignment = Alignment.Center
                ) {
                    ShareScreen(
                        isOnline = isOnlineState.value,
                        isSubmitting = isSubmittingState.value,
                        initialText = sharedText,
                        initialUrl = sharedUrl,
                        initialTitle = sharedTitle,
                        onSubmit = { text, sourceUrl, sourceTitle, contextRemarks, forcedCategory ->
                            submitCapture(
                                vercelUrl = savedVercelUrl,
                                accessToken = savedAccessToken,
                                text = text,
                                sourceUrl = sourceUrl,
                                sourceTitle = sourceTitle,
                                contextRemarks = contextRemarks,
                                forcedCategory = forcedCategory
                            )
                        },
                        onCancel = {
                            if (!isSubmittingState.value) {
                                finish()
                            }
                        }
                    )
                }
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        unregisterNetworkCallback()
    }

    private fun registerNetworkCallback() {
        val connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        isOnlineState.value = isNetworkAvailable()

        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()

        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                runOnUiThread { isOnlineState.value = true }
            }

            override fun onLost(network: Network) {
                runOnUiThread { isOnlineState.value = isNetworkAvailable() }
            }

            override fun onCapabilitiesChanged(
                network: Network,
                networkCapabilities: NetworkCapabilities
            ) {
                val hasInternet =
                    networkCapabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                runOnUiThread { isOnlineState.value = hasInternet }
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

    private fun isNetworkAvailable(): Boolean {
        val connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = connectivityManager.activeNetwork ?: return false
        val activeNetwork = connectivityManager.getNetworkCapabilities(network) ?: return false
        return activeNetwork.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            activeNetwork.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
            activeNetwork.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }

    private fun saveOfflineAndFinish(fact: OfflineFact, reasonToast: String) {
        OfflineFactStore(this).addFact(fact)
        SyncQueueWorker.enqueue(this)
        Toast.makeText(this, reasonToast, Toast.LENGTH_LONG).show()
        isSubmittingState.value = false
        finish()
    }

    private fun submitCapture(
        vercelUrl: String,
        accessToken: String,
        text: String,
        sourceUrl: String,
        sourceTitle: String,
        contextRemarks: String,
        forcedCategory: String
    ) {
        if (isSubmittingState.value) return
        isSubmittingState.value = true

        val fact = OfflineFact(
            id = UUID.randomUUID().toString(),
            text = text.trim(),
            sourceUrl = sourceUrl.trim(),
            sourceTitle = sourceTitle.trim(),
            context = contextRemarks.trim(),
            forcedCategory = forcedCategory.takeIf { it.isNotBlank() }
        )

        if (!isNetworkAvailable()) {
            saveOfflineAndFinish(fact, "Offline: Saved to auto-sync queue!")
            return
        }

        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                FactbookApiClient.submitCapture(vercelUrl, accessToken, fact)
            }

            if (result.ok) {
                val targetLabel = result.matchedTab ?: result.category ?: "Google Docs"
                val suffix = if (result.fallbackUsed) " (fallback tab)" else ""
                Toast.makeText(
                    this@ShareActivity,
                    "Synced → $targetLabel$suffix",
                    Toast.LENGTH_LONG
                ).show()
                isSubmittingState.value = false
                finish()
            } else if (result.authFailed) {
                isSubmittingState.value = false
                Toast.makeText(
                    this@ShareActivity,
                    "Unauthorized: Update your Access Token in Factbook Settings.",
                    Toast.LENGTH_LONG
                ).show()
            } else {
                saveOfflineAndFinish(
                    fact,
                    "Sync error: ${result.errorMessage}. Saved to auto-sync queue."
                )
            }
        }
    }
}

@Composable
fun ConnectionStatusBadge(isOnline: Boolean) {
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
            .padding(horizontal = 8.dp, vertical = 4.dp)
    ) {
        Box(
            modifier = Modifier
                .size(6.dp)
                .background(
                    color = if (isOnline) Color(0xFF10B981) else Color(0xFFF59E0B),
                    shape = RoundedCornerShape(3.dp)
                )
        )
        Text(
            text = if (isOnline) "ONLINE" else "OFFLINE",
            color = if (isOnline) Color(0xFF34D399) else Color(0xFFFBBF24),
            fontSize = 8.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            letterSpacing = 0.5.sp
        )
    }
}

@Composable
fun ShareScreen(
    isOnline: Boolean,
    isSubmitting: Boolean,
    initialText: String,
    initialUrl: String,
    initialTitle: String,
    onSubmit: (String, String, String, String, String) -> Unit,
    onCancel: () -> Unit
) {
    var textInput by remember { mutableStateOf(initialText) }
    var sourceUrlInput by remember { mutableStateOf(initialUrl) }
    var sourceTitleInput by remember { mutableStateOf(initialTitle) }
    var contextInput by remember { mutableStateOf("") }
    var selectedCategory by remember { mutableStateOf("") }

    val glassBg = Color(0xF20B0C18)
    val cardBorder = Color(0x33FFFFFF)
    val focusedBorderColor = Color(0xFF3B82F6)
    val textInputFieldBg = Color(0xFF121424)

    val buttonGradient = Brush.horizontalGradient(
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

    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = false, onClick = {})
            .border(1.2.dp, cardBorder, RoundedCornerShape(24.dp)),
        colors = CardDefaults.cardColors(containerColor = glassBg),
        shape = RoundedCornerShape(24.dp)
    ) {
        Column(
            modifier = Modifier
                .padding(20.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Quick Evidence Capture",
                    color = Color.White,
                    fontWeight = FontWeight.Black,
                    fontSize = 18.sp,
                    letterSpacing = (-0.5).sp
                )
                ConnectionStatusBadge(isOnline = isOnline)
            }

            OutlinedTextField(
                value = textInput,
                onValueChange = { textInput = it },
                label = { Text("Raw Citation Clipping Text", color = Color(0xFF94A3B8), fontSize = 12.sp) },
                placeholder = {
                    if (sourceUrlInput.isNotBlank()) {
                        Text("Add quote or summary for this shared link...", color = Color(0xFF64748B), fontSize = 12.sp)
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 100.dp, max = 180.dp),
                maxLines = 6,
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
                maxLines = 2,
                shape = RoundedCornerShape(16.dp),
                colors = inputColors
            )

            Spacer(modifier = Modifier.height(2.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                OutlinedButton(
                    onClick = onCancel,
                    enabled = !isSubmitting,
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White),
                    border = BorderStroke(1.dp, Color(0x33FFFFFF))
                ) {
                    Text("Cancel", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                }

                Button(
                    onClick = {
                        onSubmit(
                            textInput,
                            sourceUrlInput,
                            sourceTitleInput,
                            contextInput,
                            selectedCategory
                        )
                    },
                    enabled = textInput.isNotBlank() && !isSubmitting,
                    modifier = Modifier.weight(2f),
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
                                brush = if (textInput.isNotBlank()) buttonGradient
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
                                text = if (isOnline) "Index & Sync" else "Queue Offline",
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
