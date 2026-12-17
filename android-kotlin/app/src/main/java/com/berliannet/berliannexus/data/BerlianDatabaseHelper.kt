package com.berliannet.berliannexus.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.berliannet.berliannexus.model.PppoeCustomerEntity
import com.berliannet.berliannexus.model.PppoeProfileEntity
import com.berliannet.berliannexus.model.RouterPresetEntity
import com.berliannet.berliannexus.model.VoucherBatchEntity
import com.berliannet.berliannexus.model.VoucherProfileEntity

class BerlianDatabaseHelper(context: Context) :
    SQLiteOpenHelper(context, DATABASE_NAME, null, DATABASE_VERSION) {

    companion object {
        private const val DATABASE_NAME = "berlian_nexus.db"
        private const val DATABASE_VERSION = 1

        private const val TABLE_ROUTERS = "routers"
        private const val TABLE_VOUCHER_PROFILES = "voucher_profiles"
        private const val TABLE_VOUCHER_BATCHES = "voucher_batches"
        private const val TABLE_PPPOE_PROFILES = "pppoe_profiles"
        private const val TABLE_PPPOE_CUSTOMERS = "pppoe_customers"
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE $TABLE_ROUTERS (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                label TEXT NOT NULL,
                host TEXT NOT NULL,
                port INTEGER NOT NULL DEFAULT 8728,
                protocol TEXT NOT NULL DEFAULT 'api',
                username TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE $TABLE_VOUCHER_PROFILES (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                rate_limit TEXT NOT NULL,
                shared_users INTEGER NOT NULL DEFAULT 1,
                session_timeout TEXT NOT NULL DEFAULT '1d',
                unit_price INTEGER NOT NULL DEFAULT 5000
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE $TABLE_VOUCHER_BATCHES (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                date TEXT NOT NULL,
                profile_name TEXT NOT NULL,
                batch_note TEXT NOT NULL DEFAULT '',
                quantity INTEGER NOT NULL DEFAULT 1,
                unit_price INTEGER NOT NULL DEFAULT 0,
                total_amount INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE $TABLE_PPPOE_PROFILES (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                rate_limit TEXT NOT NULL,
                local_address TEXT NOT NULL DEFAULT '',
                remote_pool TEXT NOT NULL DEFAULT '',
                monthly_fee INTEGER NOT NULL DEFAULT 150000
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE $TABLE_PPPOE_CUSTOMERS (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                profile_name TEXT NOT NULL,
                previous_profile TEXT NOT NULL DEFAULT '',
                monthly_fee INTEGER NOT NULL DEFAULT 150000,
                status TEXT NOT NULL DEFAULT 'normal',
                payment_status TEXT NOT NULL DEFAULT 'belum_bayar',
                billing_month TEXT NOT NULL DEFAULT ''
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        db.execSQL("DROP TABLE IF EXISTS $TABLE_ROUTERS")
        db.execSQL("DROP TABLE IF EXISTS $TABLE_VOUCHER_PROFILES")
        db.execSQL("DROP TABLE IF EXISTS $TABLE_VOUCHER_BATCHES")
        db.execSQL("DROP TABLE IF EXISTS $TABLE_PPPOE_PROFILES")
        db.execSQL("DROP TABLE IF EXISTS $TABLE_PPPOE_CUSTOMERS")
        onCreate(db)
    }

    // --- CRUD ROUTERS (tanpa menyimpan password demi keamanan) ---
    fun getAllRouters(): List<RouterPresetEntity> {
        val list = mutableListOf<RouterPresetEntity>()
        readableDatabase.rawQuery(
            "SELECT id, label, host, port, protocol, username, updated_at FROM $TABLE_ROUTERS ORDER BY id DESC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    RouterPresetEntity(
                        id = c.getLong(0),
                        label = c.getString(1),
                        host = c.getString(2),
                        port = c.getInt(3),
                        protocol = c.getString(4),
                        username = c.getString(5),
                        updatedAt = c.getString(6)
                    )
                )
            }
        }
        return list
    }

    fun upsertRouter(item: RouterPresetEntity): Long {
        val cv = ContentValues().apply {
            put("label", item.label.trim())
            put("host", item.host.trim())
            put("port", item.port.coerceIn(1, 65535))
            put("protocol", item.protocol)
            put("username", item.username.trim())
            put("updated_at", item.updatedAt)
        }
        return if (item.id > 0L) {
            writableDatabase.update(TABLE_ROUTERS, cv, "id = ?", arrayOf(item.id.toString())).toLong()
        } else {
            writableDatabase.insert(TABLE_ROUTERS, null, cv)
        }
    }

    fun deleteRouter(id: Long): Int =
        writableDatabase.delete(TABLE_ROUTERS, "id = ?", arrayOf(id.toString()))

    // --- CRUD VOUCHER PROFILES ---
    fun getAllVoucherProfiles(): List<VoucherProfileEntity> {
        val list = mutableListOf<VoucherProfileEntity>()
        readableDatabase.rawQuery(
            "SELECT id, name, rate_limit, shared_users, session_timeout, unit_price FROM $TABLE_VOUCHER_PROFILES ORDER BY id DESC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    VoucherProfileEntity(
                        id = c.getLong(0),
                        name = c.getString(1),
                        rateLimit = c.getString(2),
                        sharedUsers = c.getInt(3),
                        sessionTimeout = c.getString(4),
                        unitPrice = c.getLong(5)
                    )
                )
            }
        }
        return list
    }

    fun upsertVoucherProfile(item: VoucherProfileEntity): Long {
        val cv = ContentValues().apply {
            put("name", item.name.trim())
            put("rate_limit", item.rateLimit.trim())
            put("shared_users", item.sharedUsers.coerceAtLeast(1))
            put("session_timeout", item.sessionTimeout.trim())
            put("unit_price", item.unitPrice.coerceAtLeast(0L))
        }
        return if (item.id > 0L) {
            writableDatabase.update(TABLE_VOUCHER_PROFILES, cv, "id = ?", arrayOf(item.id.toString())).toLong()
        } else {
            writableDatabase.insert(TABLE_VOUCHER_PROFILES, null, cv)
        }
    }

    fun deleteVoucherProfile(id: Long): Int =
        writableDatabase.delete(TABLE_VOUCHER_PROFILES, "id = ?", arrayOf(id.toString()))

    // --- CRUD VOUCHER BATCHES / RIWAYAT & PENJUALAN HARIAN ---
    fun getAllVoucherBatches(): List<VoucherBatchEntity> {
        val list = mutableListOf<VoucherBatchEntity>()
        readableDatabase.rawQuery(
            "SELECT id, date, profile_name, batch_note, quantity, unit_price, total_amount FROM $TABLE_VOUCHER_BATCHES ORDER BY date DESC, id DESC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    VoucherBatchEntity(
                        id = c.getLong(0),
                        date = c.getString(1),
                        profileName = c.getString(2),
                        batchNote = c.getString(3),
                        quantity = c.getInt(4),
                        unitPrice = c.getLong(5),
                        totalAmount = c.getLong(6)
                    )
                )
            }
        }
        return list
    }

    fun upsertVoucherBatch(item: VoucherBatchEntity): Long {
        val safeQty = item.quantity.coerceAtLeast(1)
        val safePrice = item.unitPrice.coerceAtLeast(0L)
        val cv = ContentValues().apply {
            put("date", item.date.trim())
            put("profile_name", item.profileName.trim())
            put("batch_note", item.batchNote.trim())
            put("quantity", safeQty)
            put("unit_price", safePrice)
            put("total_amount", safeQty * safePrice)
        }
        return if (item.id > 0L) {
            writableDatabase.update(TABLE_VOUCHER_BATCHES, cv, "id = ?", arrayOf(item.id.toString())).toLong()
        } else {
            writableDatabase.insert(TABLE_VOUCHER_BATCHES, null, cv)
        }
    }

    fun deleteVoucherBatch(id: Long): Int =
        writableDatabase.delete(TABLE_VOUCHER_BATCHES, "id = ?", arrayOf(id.toString()))

    // --- CRUD PPPOE PROFILES ---
    fun getAllPppoeProfiles(): List<PppoeProfileEntity> {
        val list = mutableListOf<PppoeProfileEntity>()
        readableDatabase.rawQuery(
            "SELECT id, name, rate_limit, local_address, remote_pool, monthly_fee FROM $TABLE_PPPOE_PROFILES ORDER BY id DESC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    PppoeProfileEntity(
                        id = c.getLong(0),
                        name = c.getString(1),
                        rateLimit = c.getString(2),
                        localAddress = c.getString(3),
                        remotePool = c.getString(4),
                        monthlyFee = c.getLong(5)
                    )
                )
            }
        }
        return list
    }

    fun upsertPppoeProfile(item: PppoeProfileEntity): Long {
        val cv = ContentValues().apply {
            put("name", item.name.trim())
            put("rate_limit", item.rateLimit.trim())
            put("local_address", item.localAddress.trim())
            put("remote_pool", item.remotePool.trim())
            put("monthly_fee", item.monthlyFee.coerceAtLeast(0L))
        }
        return if (item.id > 0L) {
            writableDatabase.update(TABLE_PPPOE_PROFILES, cv, "id = ?", arrayOf(item.id.toString())).toLong()
        } else {
            writableDatabase.insert(TABLE_PPPOE_PROFILES, null, cv)
        }
    }

    fun deletePppoeProfile(id: Long): Int =
        writableDatabase.delete(TABLE_PPPOE_PROFILES, "id = ?", arrayOf(id.toString()))

    // --- CRUD PPPOE CUSTOMERS & TAGIHAN BULANAN ---
    fun getAllPppoeCustomers(): List<PppoeCustomerEntity> {
        val list = mutableListOf<PppoeCustomerEntity>()
        readableDatabase.rawQuery(
            """
            SELECT id, username, customer_name, profile_name, previous_profile, monthly_fee, status, payment_status, billing_month
            FROM $TABLE_PPPOE_CUSTOMERS ORDER BY id DESC
            """.trimIndent(),
            null
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    PppoeCustomerEntity(
                        id = c.getLong(0),
                        username = c.getString(1),
                        customerName = c.getString(2),
                        profileName = c.getString(3),
                        previousProfile = c.getString(4),
                        monthlyFee = c.getLong(5),
                        status = c.getString(6),
                        paymentStatus = c.getString(7),
                        billingMonth = c.getString(8)
                    )
                )
            }
        }
        return list
    }

    fun upsertPppoeCustomer(item: PppoeCustomerEntity): Long {
        val cv = ContentValues().apply {
            put("username", item.username.trim())
            put("customer_name", item.customerName.trim())
            put("profile_name", item.profileName.trim())
            put("previous_profile", item.previousProfile.trim())
            put("monthly_fee", item.monthlyFee.coerceAtLeast(0L))
            put("status", item.status)
            put("payment_status", item.paymentStatus)
            put("billing_month", item.billingMonth)
        }
        return if (item.id > 0L) {
            writableDatabase.update(TABLE_PPPOE_CUSTOMERS, cv, "id = ?", arrayOf(item.id.toString())).toLong()
        } else {
            writableDatabase.insert(TABLE_PPPOE_CUSTOMERS, null, cv)
        }
    }

    fun deletePppoeCustomer(id: Long): Int =
        writableDatabase.delete(TABLE_PPPOE_CUSTOMERS, "id = ?", arrayOf(id.toString()))
}
