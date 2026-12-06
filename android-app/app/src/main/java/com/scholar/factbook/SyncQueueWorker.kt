package com.scholar.factbook

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

class SyncQueueWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(
            FactbookApiClient.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val vercelUrl = prefs.getString(FactbookApiClient.KEY_VERCEL_URL, "") ?: ""
        val accessToken = prefs.getString(FactbookApiClient.KEY_ACCESS_TOKEN, "") ?: ""

        if (vercelUrl.isBlank()) {
            return Result.failure()
        }

        val store = OfflineFactStore(applicationContext)
        val pendingFacts = store.getFacts()
        if (pendingFacts.isEmpty()) {
            return Result.success()
        }

        var hasRetryableFailure = false
        for (fact in pendingFacts) {
            val result = FactbookApiClient.submitCapture(vercelUrl, accessToken, fact)
            if (result.ok) {
                store.removeFact(fact.id)
            } else if (result.authFailed) {
                // Stop retrying automatically until user updates the Access Token
                return Result.failure()
            } else {
                hasRetryableFailure = true
            }
        }

        return if (hasRetryableFailure) Result.retry() else Result.success()
    }

    companion object {
        private const val UNIQUE_WORK_NAME = "factbook_offline_queue_sync"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<SyncQueueWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(
                    BackoffPolicy.EXPONENTIAL,
                    30,
                    TimeUnit.SECONDS
                )
                .build()

            WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                UNIQUE_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                request
            )
        }
    }
}
