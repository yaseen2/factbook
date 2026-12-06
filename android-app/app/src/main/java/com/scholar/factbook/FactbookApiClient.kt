package com.scholar.factbook

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern

data class CaptureResponseResult(
    val ok: Boolean,
    val docSyncOk: Boolean,
    val authFailed: Boolean = false,
    val category: String? = null,
    val matchedTab: String? = null,
    val fallbackUsed: Boolean = false,
    val errorMessage: String? = null
)

object FactbookApiClient {
    const val PREFS_NAME = "factbook_prefs"
    const val KEY_VERCEL_URL = "vercel_url"
    const val KEY_ACCESS_TOKEN = "access_token"

    val PREDEFINED_CATEGORIES = listOf(
        "Economy & Development",
        "Democracy & Governance",
        "Foreign Policy & Geopolitics",
        "Climate Change & Environment",
        "Technology & Digital Era",
        "Gender & Women Empowerment",
        "Education & Youth",
        "Internal Security & Extremism",
        "Justice & Human Rights",
        "Society & Culture",
        "Islamic Studies (Islamiat)",
        "Miscellaneous"
    )

    private val client = OkHttpClient.Builder()
        .connectTimeout(60, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    fun extractUrlAndText(raw: String): Pair<String, String> {
        val urlRegex = "https?://[a-zA-Z0-9\\-._~:/?#\\[\\]@!$&'()*+,;=%]+"
        val matcher = Pattern.compile(urlRegex).matcher(raw)
        if (matcher.find()) {
            val matched = matcher.group()
            val cleanUrl = matched.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '}')
            val cleanText = raw.replace(matched, "").trim()
            return Pair(cleanText, cleanUrl)
        }
        return Pair(raw.trim(), "")
    }

    private fun parseErrorMessage(responseBody: String?, fallbackCode: Int): String {
        if (responseBody.isNullOrBlank()) return "Server error (HTTP $fallbackCode)"
        return try {
            val json = JsonParser.parseString(responseBody).asJsonObject
            if (json.has("error") && !json.get("error").isJsonNull) {
                json.get("error").asString
            } else {
                responseBody
            }
        } catch (_: Exception) {
            responseBody
        }
    }

    fun submitCapture(
        vercelUrl: String,
        accessToken: String,
        fact: OfflineFact
    ): CaptureResponseResult {
        val cleanUrl = vercelUrl.trim().removeSuffix("/")
        if (cleanUrl.isEmpty() || (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://"))) {
            return CaptureResponseResult(
                ok = false,
                docSyncOk = false,
                errorMessage = "Configure a valid Vercel Workspace URL in Settings first."
            )
        }

        val json = JsonObject().apply {
            addProperty("id", fact.id)
            addProperty("text", fact.text)
            if (fact.sourceUrl.isNotBlank()) addProperty("sourceUrl", fact.sourceUrl.trim())
            if (fact.sourceTitle.isNotBlank()) addProperty("sourceTitle", fact.sourceTitle.trim())
            if (fact.context.isNotBlank()) addProperty("context", fact.context.trim())
            val forced = fact.forcedCategory?.trim().orEmpty()
            if (forced.isNotEmpty()) addProperty("forcedCategory", forced)
        }

        val requestBody = json.toString()
            .toRequestBody("application/json; charset=utf-8".toMediaType())

        val reqBuilder = Request.Builder()
            .url("$cleanUrl/api/capture")
            .post(requestBody)

        val cleanToken = accessToken.trim()
        if (cleanToken.isNotEmpty()) {
            reqBuilder.addHeader("Authorization", "Bearer $cleanToken")
        }

        return try {
            client.newCall(reqBuilder.build()).execute().use { response ->
                val bodyStr = response.body?.string()

                if (response.code == 401) {
                    return CaptureResponseResult(
                        ok = false,
                        docSyncOk = false,
                        authFailed = true,
                        errorMessage = parseErrorMessage(bodyStr, 401)
                    )
                }

                if (!response.isSuccessful) {
                    return CaptureResponseResult(
                        ok = false,
                        docSyncOk = false,
                        errorMessage = parseErrorMessage(bodyStr, response.code)
                    )
                }

                // Inspect result.docSyncAttempted and result.docSyncOk so Google Docs failures are never hidden
                try {
                    val root = JsonParser.parseString(bodyStr ?: "{}").asJsonObject
                    val result = root.getAsJsonObject("result")
                    val categoriesArr = result?.getAsJsonArray("categories")
                    val category = if (categoriesArr != null && categoriesArr.size() > 0) {
                        categoriesArr.get(0).asString
                    } else null

                    val docSyncAttempted = result?.get("docSyncAttempted")?.asBoolean ?: false
                    val docSyncOk = result?.get("docSyncOk")?.asBoolean ?: true

                    var matchedTab: String? = null
                    var fallbackUsed = false
                    var syncErrorDetails: String? = null

                    val syncMeta = result?.getAsJsonArray("syncMeta")
                    if (syncMeta != null && syncMeta.size() > 0) {
                        val firstSync = syncMeta.get(0).asJsonObject
                        if (firstSync.has("matchedTabTitle") && !firstSync.get("matchedTabTitle").isJsonNull) {
                            matchedTab = firstSync.get("matchedTabTitle").asString
                        }
                        if (firstSync.has("fallbackUsed") && !firstSync.get("fallbackUsed").isJsonNull) {
                            fallbackUsed = firstSync.get("fallbackUsed").asBoolean
                        }
                        val status = firstSync.get("status")?.asString
                        if (status == "failed" && firstSync.has("details") && !firstSync.get("details").isJsonNull) {
                            syncErrorDetails = firstSync.get("details").asString
                        }
                    }

                    if (docSyncAttempted && !docSyncOk) {
                        return CaptureResponseResult(
                            ok = false,
                            docSyncOk = false,
                            category = category,
                            matchedTab = matchedTab,
                            fallbackUsed = fallbackUsed,
                            errorMessage = syncErrorDetails ?: "Google Docs sync failed."
                        )
                    }

                    CaptureResponseResult(
                        ok = true,
                        docSyncOk = docSyncOk,
                        category = category,
                        matchedTab = matchedTab,
                        fallbackUsed = fallbackUsed
                    )
                } catch (_: Exception) {
                    // Older backend response without structured metadata
                    CaptureResponseResult(ok = true, docSyncOk = true)
                }
            }
        } catch (e: IOException) {
            CaptureResponseResult(
                ok = false,
                docSyncOk = false,
                errorMessage = e.message ?: "Network connection failure"
            )
        }
    }
}
