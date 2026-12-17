package com.berliannet.berliannexus.model

enum class MainNavTab(val label: String) {
    UTAMA("Utama"),
    MONITORING("Monitoring"),
    VOUCHER("Voucher"),
    PPPOE("PPPoE"),
    LAPORAN("Laporan")
}

data class RouterPresetEntity(
    val id: Long = 0L,
    val label: String,
    val host: String,
    val port: Int = 8728,
    val protocol: String = "api",
    val username: String = "admin",
    val updatedAt: String = ""
)

data class VoucherProfileEntity(
    val id: Long = 0L,
    val name: String,
    val rateLimit: String,
    val sharedUsers: Int = 1,
    val sessionTimeout: String = "1d",
    val unitPrice: Long = 5000L
)

data class VoucherBatchEntity(
    val id: Long = 0L,
    val date: String,
    val profileName: String,
    val batchNote: String,
    val quantity: Int,
    val unitPrice: Long,
    val totalAmount: Long
)

data class PppoeProfileEntity(
    val id: Long = 0L,
    val name: String,
    val rateLimit: String,
    val localAddress: String,
    val remotePool: String,
    val monthlyFee: Long = 150000L
)

data class PppoeCustomerEntity(
    val id: Long = 0L,
    val username: String,
    val customerName: String,
    val profileName: String,
    val previousProfile: String = "",
    val monthlyFee: Long = 150000L,
    val status: String = "normal", // normal | terisolir
    val paymentStatus: String = "belum_bayar", // lunas | belum_bayar | terisolir
    val billingMonth: String = ""
)
