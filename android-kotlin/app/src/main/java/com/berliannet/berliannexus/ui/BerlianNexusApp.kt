package com.berliannet.berliannexus.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.ConfirmationNumber
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Router
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.ShowChart
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.berliannet.berliannexus.R
import com.berliannet.berliannexus.data.BerlianDatabaseHelper
import com.berliannet.berliannexus.model.MainNavTab
import com.berliannet.berliannexus.model.PppoeCustomerEntity
import com.berliannet.berliannexus.model.PppoeProfileEntity
import com.berliannet.berliannexus.model.RouterPresetEntity
import com.berliannet.berliannexus.model.VoucherBatchEntity
import com.berliannet.berliannexus.model.VoucherProfileEntity
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private fun formatRupiah(amount: Long): String {
    val nf = NumberFormat.getCurrencyInstance(Locale("id", "ID"))
    nf.maximumFractionDigits = 0
    return nf.format(amount)
}

private fun todayIso(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
private fun monthIso(): String = SimpleDateFormat("yyyy-MM", Locale.US).format(Date())

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BerlianNexusApp() {
    val context = LocalContext.current
    val db = remember { BerlianDatabaseHelper(context) }

    var activeTab by remember { mutableStateOf(MainNavTab.UTAMA) }
    var routers by remember { mutableStateOf(db.getAllRouters()) }
    var voucherProfiles by remember { mutableStateOf(db.getAllVoucherProfiles()) }
    var voucherBatches by remember { mutableStateOf(db.getAllVoucherBatches()) }
    var pppoeProfiles by remember { mutableStateOf(db.getAllPppoeProfiles()) }
    var pppoeCustomers by remember { mutableStateOf(db.getAllPppoeCustomers()) }

    var showRouterDialog by remember { mutableStateOf(false) }
    var editingRouter by remember { mutableStateOf<RouterPresetEntity?>(null) }

    var voucherSubTab by remember { mutableIntStateOf(0) } // 0: Voucher, 1: Profile, 2: Online, 3: Perangkat, 4: Riwayat
    var selectedVoucherCharset by remember { mutableStateOf("alnum") }
    var pppoeSubTab by remember { mutableIntStateOf(0) } // 0: Pelanggan, 1: Profile, 2: Pengaturan
    var isolirProfileName by remember { mutableStateOf("isolir") }

    var showVoucherBatchDialog by remember { mutableStateOf(false) }
    var editingVoucherBatch by remember { mutableStateOf<VoucherBatchEntity?>(null) }

    var showVoucherProfileDialog by remember { mutableStateOf(false) }
    var editingVoucherProfile by remember { mutableStateOf<VoucherProfileEntity?>(null) }

    var showCustomerDialog by remember { mutableStateOf(false) }
    var editingCustomer by remember { mutableStateOf<PppoeCustomerEntity?>(null) }

    var showPppoeProfileDialog by remember { mutableStateOf(false) }
    var editingPppoeProfile by remember { mutableStateOf<PppoeProfileEntity?>(null) }

    fun reloadAll() {
        routers = db.getAllRouters()
        voucherProfiles = db.getAllVoucherProfiles()
        voucherBatches = db.getAllVoucherBatches()
        pppoeProfiles = db.getAllPppoeProfiles()
        pppoeCustomers = db.getAllPppoeCustomers()
    }

    val activeRouter = routers.firstOrNull()

    Scaffold(
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = Color(0xFF09090B),
                    titleContentColor = Color.White,
                    actionIconContentColor = Color(0xFF4ADE80)
                ),
                title = {
                    Image(
                        painter = painterResource(id = R.drawable.logo_berlian_nexus),
                        contentDescription = "BERLIAN NEXUS By: BERLIAN NET",
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.height(42.dp)
                    )
                }
            )
        },
        bottomBar = {
            NavigationBar(containerColor = Color(0xFF09090B)) {
                val icons = mapOf(
                    MainNavTab.UTAMA to Icons.Default.Dashboard,
                    MainNavTab.MONITORING to Icons.Default.ShowChart,
                    MainNavTab.VOUCHER to Icons.Default.ConfirmationNumber,
                    MainNavTab.PPPOE to Icons.Default.Security,
                    MainNavTab.LAPORAN to Icons.Default.BarChart
                )
                val tabColors = mapOf(
                    MainNavTab.UTAMA to Color(0xFF16A34A),
                    MainNavTab.MONITORING to Color(0xFF0891B2),
                    MainNavTab.VOUCHER to Color(0xFFD97706),
                    MainNavTab.PPPOE to Color(0xFF2563EB),
                    MainNavTab.LAPORAN to Color(0xFF9333EA)
                )
                MainNavTab.entries.forEach { tab ->
                    val accent = tabColors.getValue(tab)
                    NavigationBarItem(
                        selected = activeTab == tab,
                        onClick = { activeTab = tab },
                        icon = { Icon(icons.getValue(tab), contentDescription = tab.label) },
                        label = { Text(tab.label, maxLines = 1) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = Color.White,
                            selectedTextColor = Color.White,
                            indicatorColor = accent,
                            unselectedIconColor = accent.copy(alpha = 0.85f),
                            unselectedTextColor = Color(0xFFE4E4E7)
                        )
                    )
                }
            }
        },
        floatingActionButton = {
            when (activeTab) {
                MainNavTab.VOUCHER -> {
                    FloatingActionButton(
                        onClick = {
                            if (voucherSubTab == 1) {
                                editingVoucherProfile = null
                                showVoucherProfileDialog = true
                            } else {
                                editingVoucherBatch = null
                                showVoucherBatchDialog = true
                            }
                        }
                    ) {
                        Icon(Icons.Default.Add, contentDescription = "Tambah Data Voucher")
                    }
                }

                MainNavTab.PPPOE -> {
                    if (pppoeSubTab != 2) {
                        FloatingActionButton(
                            onClick = {
                                if (pppoeSubTab == 1) {
                                    editingPppoeProfile = null
                                    showPppoeProfileDialog = true
                                } else {
                                    editingCustomer = null
                                    showCustomerDialog = true
                                }
                            }
                        ) {
                            Icon(Icons.Default.Add, contentDescription = "Tambah Data PPPoE")
                        }
                    }
                }

                else -> Unit
            }
        }
    ) { padding ->
        when (activeTab) {
            MainNavTab.UTAMA -> MenuUtamaScreen(
                modifier = Modifier.padding(padding),
                routers = routers,
                activeRouter = activeRouter,
                hotspotCount = voucherBatches.sumOf { it.quantity },
                pppoeCount = pppoeCustomers.size,
                onNavigateMonitoring = { activeTab = MainNavTab.MONITORING },
                onOpenRouterDialog = { preset ->
                    editingRouter = preset
                    showRouterDialog = true
                },
                onDeleteRouter = { id ->
                    db.deleteRouter(id)
                    reloadAll()
                }
            )

            MainNavTab.MONITORING -> LiveMonitoringScreen(
                modifier = Modifier.padding(padding),
                activeRouter = activeRouter
            )

            MainNavTab.VOUCHER -> VoucherScreen(
                modifier = Modifier.padding(padding),
                subTab = voucherSubTab,
                onSubTabChange = { voucherSubTab = it },
                selectedCharset = selectedVoucherCharset,
                onCharsetChange = { selectedVoucherCharset = it },
                profiles = voucherProfiles,
                batches = voucherBatches,
                onEditProfile = {
                    editingVoucherProfile = it
                    showVoucherProfileDialog = true
                },
                onDeleteProfile = { id ->
                    db.deleteVoucherProfile(id)
                    reloadAll()
                },
                onEditBatch = {
                    editingVoucherBatch = it
                    showVoucherBatchDialog = true
                },
                onDeleteBatch = { id ->
                    db.deleteVoucherBatch(id)
                    reloadAll()
                }
            )

            MainNavTab.PPPOE -> PppoeScreen(
                modifier = Modifier.padding(padding),
                subTab = pppoeSubTab,
                onSubTabChange = { pppoeSubTab = it },
                customers = pppoeCustomers,
                profiles = pppoeProfiles,
                isolirProfileName = isolirProfileName,
                onIsolirProfileNameChange = { isolirProfileName = it },
                onToggleIsolate = { cust ->
                    val isIsolated = cust.status == "terisolir"
                    val updated = if (isIsolated) {
                        cust.copy(
                            status = "normal",
                            paymentStatus = "belum_bayar",
                            profileName = cust.previousProfile.ifBlank { "default" },
                            previousProfile = ""
                        )
                    } else {
                        cust.copy(
                            status = "terisolir",
                            paymentStatus = "terisolir",
                            previousProfile = cust.profileName,
                            profileName = isolirProfileName
                        )
                    }
                    db.upsertPppoeCustomer(updated)
                    reloadAll()
                },
                onEditCustomer = {
                    editingCustomer = it
                    showCustomerDialog = true
                },
                onDeleteCustomer = { id ->
                    db.deletePppoeCustomer(id)
                    reloadAll()
                },
                onEditProfile = {
                    editingPppoeProfile = it
                    showPppoeProfileDialog = true
                },
                onDeleteProfile = { id ->
                    db.deletePppoeProfile(id)
                    reloadAll()
                }
            )

            MainNavTab.LAPORAN -> LaporanScreen(
                modifier = Modifier.padding(padding),
                batches = voucherBatches,
                customers = pppoeCustomers,
                onTogglePaid = { cust ->
                    val nextStatus = if (cust.paymentStatus == "lunas") "belum_bayar" else "lunas"
                    db.upsertPppoeCustomer(cust.copy(paymentStatus = nextStatus))
                    reloadAll()
                }
            )
        }
    }

    if (showRouterDialog) {
        RouterCrudDialog(
            initial = editingRouter,
            onDismiss = { showRouterDialog = false },
            onSave = { entity ->
                db.upsertRouter(entity.copy(updatedAt = todayIso()))
                reloadAll()
                showRouterDialog = false
            }
        )
    }

    if (showVoucherProfileDialog) {
        VoucherProfileCrudDialog(
            initial = editingVoucherProfile,
            onDismiss = { showVoucherProfileDialog = false },
            onSave = { entity ->
                db.upsertVoucherProfile(entity)
                reloadAll()
                showVoucherProfileDialog = false
            }
        )
    }

    if (showVoucherBatchDialog) {
        VoucherBatchCrudDialog(
            initial = editingVoucherBatch,
            defaultCharset = selectedVoucherCharset,
            profiles = voucherProfiles,
            onDismiss = { showVoucherBatchDialog = false },
            onSave = { entity ->
                db.upsertVoucherBatch(entity)
                reloadAll()
                showVoucherBatchDialog = false
            }
        )
    }

    if (showCustomerDialog) {
        PppoeCustomerCrudDialog(
            initial = editingCustomer,
            profiles = pppoeProfiles,
            onDismiss = { showCustomerDialog = false },
            onSave = { entity ->
                db.upsertPppoeCustomer(entity)
                reloadAll()
                showCustomerDialog = false
            }
        )
    }

    if (showPppoeProfileDialog) {
        PppoeProfileCrudDialog(
            initial = editingPppoeProfile,
            onDismiss = { showPppoeProfileDialog = false },
            onSave = { entity ->
                db.upsertPppoeProfile(entity)
                reloadAll()
                showPppoeProfileDialog = false
            }
        )
    }
}

@Composable
private fun MenuUtamaScreen(
    modifier: Modifier,
    routers: List<RouterPresetEntity>,
    activeRouter: RouterPresetEntity?,
    hotspotCount: Int,
    pppoeCount: Int,
    onNavigateMonitoring: () -> Unit,
    onOpenRouterDialog: (RouterPresetEntity?) -> Unit,
    onDeleteRouter: (Long) -> Unit
) {
    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "Menu Utama",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Button(
                        onClick = onNavigateMonitoring,
                        modifier = Modifier
                            .weight(1f)
                            .height(36.dp),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                            containerColor = Color(0xFF0891B2),
                            contentColor = Color.White
                        )
                    ) {
                        Text("Live Monitoring", style = MaterialTheme.typography.labelMedium, maxLines = 1)
                    }
                    Button(
                        onClick = { onOpenRouterDialog(null) },
                        modifier = Modifier
                            .weight(1f)
                            .height(36.dp),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                            containerColor = Color(0xFF16A34A),
                            contentColor = Color.White
                        )
                    ) {
                        Text(
                            text = if (activeRouter != null) activeRouter.label else "Konek MikroTik",
                            style = MaterialTheme.typography.labelMedium,
                            maxLines = 1
                        )
                    }
                }
            }
        }

        // 4 Kartu: Status Router, System ROS, CPU, RAM (tanpa penomoran, full warna)
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "Status Router",
                    value = if (activeRouter != null) "Online" else "Offline",
                    subtitle = activeRouter?.host ?: "Belum terhubung",
                    containerColor = if (activeRouter != null) Color(0xFF059669) else Color(0xFFE11D48),
                    titleColor = Color(0xFFD1FAE5),
                    valueColor = Color.White,
                    subtitleColor = Color.White.copy(alpha = 0.9f)
                )
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "System ROS",
                    value = activeRouter?.protocol?.uppercase() ?: "-",
                    subtitle = activeRouter?.label ?: "RouterOS API",
                    containerColor = Color(0xFF2563EB),
                    titleColor = Color(0xFFDBEAFE),
                    valueColor = Color.White,
                    subtitleColor = Color.White.copy(alpha = 0.9f)
                )
            }
        }

        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "CPU",
                    value = if (activeRouter != null) "12%" else "-",
                    subtitle = "Router Core Load",
                    containerColor = Color(0xFFD97706),
                    titleColor = Color(0xFFFEF3C7),
                    valueColor = Color.White,
                    subtitleColor = Color.White.copy(alpha = 0.9f)
                )
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "RAM",
                    value = if (activeRouter != null) "34%" else "-",
                    subtitle = "Memori Terpakai",
                    containerColor = Color(0xFF7C3AED),
                    titleColor = Color(0xFFEDE9FE),
                    valueColor = Color.White,
                    subtitleColor = Color.White.copy(alpha = 0.9f)
                )
            }
        }

        // Bagian Pengguna Online -> di bawahnya HOTSPOT dan PPPoE
        item {
            Spacer(Modifier.height(4.dp))
            Text(
                text = "Pengguna Online",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold
            )
        }

        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "HOTSPOT",
                    value = hotspotCount.toString(),
                    subtitle = "Voucher / Sesi Tercatat",
                    containerColor = Color(0xFF0D9488),
                    titleColor = Color(0xFFCCFBF1),
                    valueColor = Color.White,
                    subtitleColor = Color.White.copy(alpha = 0.9f)
                )
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "PPPoE",
                    value = pppoeCount.toString(),
                    subtitle = "Pelanggan Terdaftar",
                    containerColor = Color(0xFF4F46E5),
                    titleColor = Color(0xFFE0E7FF),
                    valueColor = Color.White,
                    subtitleColor = Color.White.copy(alpha = 0.9f)
                )
            }
        }

        item {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Daftar Router SQLite (${routers.size})",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold
                )
                TextButton(onClick = { onOpenRouterDialog(null) }) {
                    Text("+ Tambah Router")
                }
            }
        }

        items(routers, key = { it.id }) { router ->
            Surface(
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(router.label, fontWeight = FontWeight.SemiBold)
                        Text(
                            text = "${router.username}@${router.host}:${router.port} (${router.protocol})",
                            style = MaterialTheme.typography.bodySmall,
                            fontFamily = FontFamily.Monospace,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    IconButton(onClick = { onOpenRouterDialog(router) }) {
                        Icon(Icons.Default.Edit, contentDescription = "Edit Router")
                    }
                    IconButton(onClick = { onDeleteRouter(router.id) }) {
                        Icon(Icons.Default.Delete, contentDescription = "Hapus Router")
                    }
                }
            }
        }
    }
}

@Composable
private fun LiveMonitoringScreen(
    modifier: Modifier,
    activeRouter: RouterPresetEntity?
) {
    val pages = listOf("Trafik Keseluruhan", "Trafik Hotspot", "Trafik PPPoE")
    val pagerState = rememberPagerState(pageCount = { pages.size })
    val scope = rememberCoroutineScope()

    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text(
            text = "Live Monitoring Trafik",
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold
        )

        val pageColors = listOf(Color(0xFF059669), Color(0xFFD97706), Color(0xFF2563EB))
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(pages.size) { index ->
                val chipColor = pageColors[index % pageColors.size]
                FilterChip(
                    selected = pagerState.currentPage == index,
                    onClick = { scope.launch { pagerState.animateScrollToPage(index) } },
                    label = { Text(pages[index], fontWeight = FontWeight.SemiBold) },
                    colors = FilterChipDefaults.filterChipColors(
                        containerColor = chipColor.copy(alpha = 0.88f),
                        labelColor = Color.White,
                        selectedContainerColor = chipColor,
                        selectedLabelColor = Color.White
                    ),
                    border = FilterChipDefaults.filterChipBorder(
                        enabled = true,
                        selected = pagerState.currentPage == index,
                        borderColor = Color.White.copy(alpha = 0.4f),
                        selectedBorderColor = Color.White,
                        borderWidth = 1.dp,
                        selectedBorderWidth = 2.dp
                    )
                )
            }
        }

        HorizontalPager(
            state = pagerState,
            modifier = Modifier.weight(1f)
        ) { page ->
            Surface(
                modifier = Modifier.fillMaxSize(),
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = pages[page],
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "Geser kartu ke kiri atau kanan untuk berpindah antara Trafik Keseluruhan, Hotspot, dan PPPoE.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        MetricBox(
                            modifier = Modifier.weight(1f),
                            title = "Hijau = Unduh (RX)",
                            value = if (activeRouter != null) "24.8 Mbps" else "0 Mbps",
                            containerColor = Color(0xFF16A34A),
                            titleColor = Color(0xFFDCFCE7),
                            valueColor = Color.White
                        )
                        MetricBox(
                            modifier = Modifier.weight(1f),
                            title = "Hitam = Unggah (TX)",
                            value = if (activeRouter != null) "6.4 Mbps" else "0 Mbps",
                            containerColor = Color(0xFF09090B),
                            titleColor = Color(0xFFD4D4D8),
                            valueColor = Color.White
                        )
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(150.dp)
                            .background(Color(0xFFF4F4F5), RoundedCornerShape(10.dp))
                            .padding(12.dp)
                    ) {
                        val rxSamples = listOf(0.28f, 0.42f, 0.36f, 0.65f, 0.58f, 0.80f, 0.72f)
                        val txSamples = listOf(0.14f, 0.22f, 0.18f, 0.32f, 0.26f, 0.40f, 0.34f)
                        Canvas(modifier = Modifier.fillMaxSize()) {
                            val stepX = size.width / (rxSamples.size - 1)
                            val rxPath = Path()
                            val txPath = Path()
                            rxSamples.forEachIndexed { idx, v ->
                                val x = idx * stepX
                                val y = size.height * (1f - v)
                                if (idx == 0) rxPath.moveTo(x, y) else rxPath.lineTo(x, y)
                            }
                            txSamples.forEachIndexed { idx, v ->
                                val x = idx * stepX
                                val y = size.height * (1f - v)
                                if (idx == 0) txPath.moveTo(x, y) else txPath.lineTo(x, y)
                            }
                            drawPath(
                                path = rxPath,
                                color = Color(0xFF16A34A),
                                style = Stroke(width = 6f, cap = StrokeCap.Round)
                            )
                            drawPath(
                                path = txPath,
                                color = Color(0xFF09090B),
                                style = Stroke(width = 5f, cap = StrokeCap.Round)
                            )
                            drawLine(
                                color = Color(0xFFD4D4D8),
                                start = Offset(0f, size.height),
                                end = Offset(size.width, size.height),
                                strokeWidth = 2f
                            )
                        }
                    }
                    Text(
                        text = if (activeRouter != null) {
                            "Router target: ${activeRouter.host}:${activeRouter.port}"
                        } else {
                            "Tambahkan koneksi router pada Menu Utama untuk pembacaan live RouterOS."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }
    }
}

@Composable
private fun VoucherScreen(
    modifier: Modifier,
    subTab: Int,
    onSubTabChange: (Int) -> Unit,
    selectedCharset: String,
    onCharsetChange: (String) -> Unit,
    profiles: List<VoucherProfileEntity>,
    batches: List<VoucherBatchEntity>,
    onEditProfile: (VoucherProfileEntity) -> Unit,
    onDeleteProfile: (Long) -> Unit,
    onEditBatch: (VoucherBatchEntity) -> Unit,
    onDeleteBatch: (Long) -> Unit
) {
    val charsetOptions = listOf(
        "upper" to "BERLIAN",
        "lower" to "berlian",
        "mixed" to "BerLIaN",
        "alnum" to "B6E7RL3IAN",
        "lower_alnum" to "b2er9li6an",
        "mixed_alnum" to "B3eR6Li7aN",
        "digits" to "4619746267"
    )
    val subMenus = listOf("Voucher", "Profile", "Pengguna Online", "Daftar Perangkat", "Riwayat Voucher")
    val subColors = listOf(
        Color(0xFFD97706),
        Color(0xFF2563EB),
        Color(0xFF059669),
        Color(0xFF7C3AED),
        Color(0xFFE11D48)
    )
    Column(modifier = modifier.fillMaxSize()) {
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(subMenus.size) { idx ->
                val chipColor = subColors[idx % subColors.size]
                FilterChip(
                    selected = subTab == idx,
                    onClick = { onSubTabChange(idx) },
                    label = { Text(subMenus[idx], fontWeight = FontWeight.SemiBold) },
                    colors = FilterChipDefaults.filterChipColors(
                        containerColor = chipColor.copy(alpha = 0.88f),
                        labelColor = Color.White,
                        selectedContainerColor = chipColor,
                        selectedLabelColor = Color.White
                    ),
                    border = FilterChipDefaults.filterChipBorder(
                        enabled = true,
                        selected = subTab == idx,
                        borderColor = Color.White.copy(alpha = 0.4f),
                        selectedBorderColor = Color.White,
                        borderWidth = 1.dp,
                        selectedBorderWidth = 2.dp
                    )
                )
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            when (subTab) {
                1 -> {
                    if (profiles.isEmpty()) {
                        item { EmptyHint("Belum ada Profile Hotspot. Tekan tombol + untuk menambah profile.") }
                    }
                    items(profiles, key = { it.id }) { prof ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(prof.name, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        text = "${prof.rateLimit} · ${prof.sessionTimeout} · ${formatRupiah(prof.unitPrice)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        fontFamily = FontFamily.Monospace
                                    )
                                }
                                IconButton(onClick = { onEditProfile(prof) }) {
                                    Icon(Icons.Default.Edit, contentDescription = "Edit Profile")
                                }
                                IconButton(onClick = { onDeleteProfile(prof.id) }) {
                                    Icon(Icons.Default.Delete, contentDescription = "Hapus Profile")
                                }
                            }
                        }
                    }
                }

                2 -> item {
                    EmptyHint("Pengguna Online Hotspot tampil saat terhubung ke RouterOS API aktif.")
                }

                3 -> item {
                    EmptyHint("Daftar Perangkat (MAC/IP Hotspot Host) tampil saat router terhubung.")
                }

                else -> {
                    if (subTab == 0) {
                        item {
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = Color(0xFFD97706),
                                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.25f))
                            ) {
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(
                                        text = "Pilihan Karakter",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold,
                                        color = Color.White
                                    )
                                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        items(charsetOptions) { (key, label) ->
                                            FilterChip(
                                                selected = selectedCharset == key,
                                                onClick = { onCharsetChange(key) },
                                                label = {
                                                    Text(
                                                        label,
                                                        fontFamily = FontFamily.Monospace,
                                                        fontWeight = FontWeight.SemiBold
                                                    )
                                                },
                                                colors = FilterChipDefaults.filterChipColors(
                                                    containerColor = Color(0xFF09090B).copy(alpha = 0.72f),
                                                    labelColor = Color.White,
                                                    selectedContainerColor = Color(0xFF16A34A),
                                                    selectedLabelColor = Color.White
                                                )
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (batches.isEmpty()) {
                        item { EmptyHint("Belum ada batch voucher di SQLite. Tekan tombol + untuk membuat batch.") }
                    }
                    items(batches, key = { it.id }) { batch ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        text = "${batch.profileName} · ${batch.quantity} voucher",
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    Text(
                                        text = "${batch.date} · ${formatRupiah(batch.totalAmount)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        fontFamily = FontFamily.Monospace
                                    )
                                }
                                IconButton(onClick = { onEditBatch(batch) }) {
                                    Icon(Icons.Default.Edit, contentDescription = "Edit Voucher Batch")
                                }
                                IconButton(onClick = { onDeleteBatch(batch.id) }) {
                                    Icon(Icons.Default.Delete, contentDescription = "Hapus Voucher Batch")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PppoeScreen(
    modifier: Modifier,
    subTab: Int,
    onSubTabChange: (Int) -> Unit,
    customers: List<PppoeCustomerEntity>,
    profiles: List<PppoeProfileEntity>,
    isolirProfileName: String,
    onIsolirProfileNameChange: (String) -> Unit,
    onToggleIsolate: (PppoeCustomerEntity) -> Unit,
    onEditCustomer: (PppoeCustomerEntity) -> Unit,
    onDeleteCustomer: (Long) -> Unit,
    onEditProfile: (PppoeProfileEntity) -> Unit,
    onDeleteProfile: (Long) -> Unit
) {
    val subMenus = listOf("Pelanggan", "Profile", "Pengaturan")
    val subColors = listOf(Color(0xFF2563EB), Color(0xFF0D9488), Color(0xFFD97706))
    Column(modifier = modifier.fillMaxSize()) {
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(subMenus.size) { idx ->
                val chipColor = subColors[idx % subColors.size]
                FilterChip(
                    selected = subTab == idx,
                    onClick = { onSubTabChange(idx) },
                    label = { Text(subMenus[idx], fontWeight = FontWeight.SemiBold) },
                    colors = FilterChipDefaults.filterChipColors(
                        containerColor = chipColor.copy(alpha = 0.88f),
                        labelColor = Color.White,
                        selectedContainerColor = chipColor,
                        selectedLabelColor = Color.White
                    ),
                    border = FilterChipDefaults.filterChipBorder(
                        enabled = true,
                        selected = subTab == idx,
                        borderColor = Color.White.copy(alpha = 0.4f),
                        selectedBorderColor = Color.White,
                        borderWidth = 1.dp,
                        selectedBorderWidth = 2.dp
                    )
                )
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            when (subTab) {
                1 -> {
                    if (profiles.isEmpty()) {
                        item { EmptyHint("Belum ada Profile PPPoE. Tekan + untuk menambah profile.") }
                    }
                    items(profiles, key = { it.id }) { prof ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(prof.name, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        text = "${prof.rateLimit} · Pool ${prof.remotePool.ifBlank { "-" }} · ${formatRupiah(prof.monthlyFee)}/bln",
                                        style = MaterialTheme.typography.bodySmall,
                                        fontFamily = FontFamily.Monospace
                                    )
                                }
                                IconButton(onClick = { onEditProfile(prof) }) {
                                    Icon(Icons.Default.Edit, contentDescription = "Edit Profile PPPoE")
                                }
                                IconButton(onClick = { onDeleteProfile(prof.id) }) {
                                    Icon(Icons.Default.Delete, contentDescription = "Hapus Profile PPPoE")
                                }
                            }
                        }
                    }
                }

                2 -> {
                    item {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Text("Pengaturan Isolir PPPoE", fontWeight = FontWeight.SemiBold)
                                OutlinedTextField(
                                    value = isolirProfileName,
                                    onValueChange = onIsolirProfileNameChange,
                                    label = { Text("Nama Profil Isolir") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }
                }

                else -> {
                    if (customers.isEmpty()) {
                        item { EmptyHint("Belum ada pelanggan PPPoE di SQLite. Tekan + untuk menambah pelanggan.") }
                    }
                    items(customers, key = { it.id }) { cust ->
                        val isIsolated = cust.status == "terisolir"
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Text(cust.customerName, fontWeight = FontWeight.SemiBold)
                                        Text(
                                            text = "${cust.username} · ${cust.profileName} · ${formatRupiah(cust.monthlyFee)}",
                                            style = MaterialTheme.typography.bodySmall,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                    IconButton(onClick = { onEditCustomer(cust) }) {
                                        Icon(Icons.Default.Edit, contentDescription = "Edit Pelanggan")
                                    }
                                    IconButton(onClick = { onDeleteCustomer(cust.id) }) {
                                        Icon(Icons.Default.Delete, contentDescription = "Hapus Pelanggan")
                                    }
                                }
                                Row(
                                    Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = if (isIsolated) "Status: Terisolir" else "Status: Normal",
                                        color = if (isIsolated) Color(0xFFDC2626) else Color(0xFF059669),
                                        style = MaterialTheme.typography.labelMedium,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    OutlinedButton(onClick = { onToggleIsolate(cust) }) {
                                        Text(if (isIsolated) "Buka Isolir" else "Isolir")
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

@Composable
private fun LaporanScreen(
    modifier: Modifier,
    batches: List<VoucherBatchEntity>,
    customers: List<PppoeCustomerEntity>,
    onTogglePaid: (PppoeCustomerEntity) -> Unit
) {
    val today = todayIso()
    val thisMonth = monthIso()

    val voucherToday = batches.filter { it.date == today }.sumOf { it.totalAmount }
    val voucherMonth = batches.filter { it.date.startsWith(thisMonth) }.sumOf { it.totalAmount }
    val pppoePaidMonth = customers.filter { it.paymentStatus == "lunas" }.sumOf { it.monthlyFee }
    val yearlyTotal = batches.sumOf { it.totalAmount } + pppoePaidMonth

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Text(
                text = "Laporan Keuangan SQLite",
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold
            )
        }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "Voucher Hari Ini",
                    value = formatRupiah(voucherToday),
                    containerColor = Color(0xFF059669),
                    titleColor = Color(0xFFD1FAE5),
                    valueColor = Color.White
                )
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "Voucher Bulan Ini",
                    value = formatRupiah(voucherMonth),
                    containerColor = Color(0xFF0D9488),
                    titleColor = Color(0xFFCCFBF1),
                    valueColor = Color.White
                )
            }
        }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "PPPoE Bulanan (Lunas)",
                    value = formatRupiah(pppoePaidMonth),
                    containerColor = Color(0xFF2563EB),
                    titleColor = Color(0xFFDBEAFE),
                    valueColor = Color.White
                )
                MetricBox(
                    modifier = Modifier.weight(1f),
                    title = "Akumulasi Tahunan",
                    value = formatRupiah(yearlyTotal),
                    containerColor = Color(0xFF7C3AED),
                    titleColor = Color(0xFFEDE9FE),
                    valueColor = Color.White
                )
            }
        }
        item {
            Text(
                text = "Status Pembayaran PPPoE",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold
            )
        }
        items(customers, key = { it.id }) { cust ->
            Surface(
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(cust.customerName, fontWeight = FontWeight.SemiBold)
                        Text(
                            text = "${formatRupiah(cust.monthlyFee)} · ${cust.paymentStatus.uppercase()}",
                            style = MaterialTheme.typography.bodySmall,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                    OutlinedButton(onClick = { onTogglePaid(cust) }) {
                        Text(if (cust.paymentStatus == "lunas") "Batal Lunas" else "Tandai Lunas")
                    }
                }
            }
        }
    }
}

@Composable
private fun MetricBox(
    modifier: Modifier = Modifier,
    title: String,
    value: String,
    subtitle: String? = null,
    containerColor: Color = MaterialTheme.colorScheme.surface,
    titleColor: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    valueColor: Color = MaterialTheme.colorScheme.onSurface,
    subtitleColor: Color = MaterialTheme.colorScheme.onSurfaceVariant
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(12.dp),
        color = containerColor,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Column(Modifier.padding(14.dp)) {
            Text(
                text = title,
                style = MaterialTheme.typography.labelMedium,
                color = titleColor
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = value,
                style = MaterialTheme.typography.titleLarge,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
                color = valueColor
            )
            if (subtitle != null) {
                Spacer(Modifier.height(2.dp))
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.labelSmall,
                    color = subtitleColor
                )
            }
        }
    }
}

@Composable
private fun EmptyHint(text: String) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Text(
            text = text,
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun RouterCrudDialog(
    initial: RouterPresetEntity?,
    onDismiss: () -> Unit,
    onSave: (RouterPresetEntity) -> Unit
) {
    var label by remember { mutableStateOf(initial?.label ?: "") }
    var host by remember { mutableStateOf(initial?.host ?: "") }
    var port by remember { mutableStateOf((initial?.port ?: 8728).toString()) }
    var protocol by remember { mutableStateOf(initial?.protocol ?: "api") }
    var username by remember { mutableStateOf(initial?.username ?: "admin") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial != null) "Edit Router SQLite" else "Tambah Router SQLite") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = label, onValueChange = { label = it }, label = { Text("Nama Router") }, singleLine = true)
                OutlinedTextField(value = host, onValueChange = { host = it }, label = { Text("Host / IP / Domain") }, singleLine = true)
                OutlinedTextField(value = port, onValueChange = { port = it }, label = { Text("Port (8728/8729/443)") }, singleLine = true)
                OutlinedTextField(value = protocol, onValueChange = { protocol = it }, label = { Text("Protokol (api/api-ssl/rest-https)") }, singleLine = true)
                OutlinedTextField(value = username, onValueChange = { username = it }, label = { Text("Username API") }, singleLine = true)
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (host.isNotBlank() && username.isNotBlank()) {
                        onSave(
                            RouterPresetEntity(
                                id = initial?.id ?: 0L,
                                label = label.ifBlank { host },
                                host = host,
                                port = port.toIntOrNull() ?: 8728,
                                protocol = protocol.ifBlank { "api" },
                                username = username
                            )
                        )
                    }
                }
            ) { Text("Simpan") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Batal") } }
    )
}

@Composable
private fun VoucherProfileCrudDialog(
    initial: VoucherProfileEntity?,
    onDismiss: () -> Unit,
    onSave: (VoucherProfileEntity) -> Unit
) {
    var name by remember { mutableStateOf(initial?.name ?: "") }
    var rateLimit by remember { mutableStateOf(initial?.rateLimit ?: "2M/5M") }
    var timeout by remember { mutableStateOf(initial?.sessionTimeout ?: "1d") }
    var price by remember { mutableStateOf((initial?.unitPrice ?: 5000L).toString()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial != null) "Edit Profile Hotspot" else "Tambah Profile Hotspot") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Nama Profile") }, singleLine = true)
                OutlinedTextField(value = rateLimit, onValueChange = { rateLimit = it }, label = { Text("Rate Limit (2M/5M)") }, singleLine = true)
                OutlinedTextField(value = timeout, onValueChange = { timeout = it }, label = { Text("Session Timeout") }, singleLine = true)
                OutlinedTextField(value = price, onValueChange = { price = it }, label = { Text("Harga Satuan (Rp)") }, singleLine = true)
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (name.isNotBlank()) {
                        onSave(
                            VoucherProfileEntity(
                                id = initial?.id ?: 0L,
                                name = name,
                                rateLimit = rateLimit,
                                sessionTimeout = timeout,
                                unitPrice = price.toLongOrNull() ?: 0L
                            )
                        )
                    }
                }
            ) { Text("Simpan") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Batal") } }
    )
}

@Composable
private fun VoucherBatchCrudDialog(
    initial: VoucherBatchEntity?,
    defaultCharset: String = "alnum",
    profiles: List<VoucherProfileEntity>,
    onDismiss: () -> Unit,
    onSave: (VoucherBatchEntity) -> Unit
) {
    val charsetOptions = listOf(
        "upper" to "BERLIAN",
        "lower" to "berlian",
        "mixed" to "BerLIaN",
        "alnum" to "B6E7RL3IAN",
        "lower_alnum" to "b2er9li6an",
        "mixed_alnum" to "B3eR6Li7aN",
        "digits" to "4619746267"
    )
    var date by remember { mutableStateOf(initial?.date ?: todayIso()) }
    var profileName by remember { mutableStateOf(initial?.profileName ?: profiles.firstOrNull()?.name ?: "1 Hari") }
    var qty by remember { mutableStateOf((initial?.quantity ?: 10).toString()) }
    var price by remember { mutableStateOf((initial?.unitPrice ?: 5000L).toString()) }
    var charset by remember { mutableStateOf(defaultCharset) }

    val sampleVoucher = charsetOptions.firstOrNull { it.first == charset }?.second ?: "B6E7RL3IAN"

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial != null) "Edit Batch Voucher" else "Buat Batch Voucher") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = date, onValueChange = { date = it }, label = { Text("Tanggal (YYYY-MM-DD)") }, singleLine = true)
                OutlinedTextField(value = profileName, onValueChange = { profileName = it }, label = { Text("Profil Voucher") }, singleLine = true)
                OutlinedTextField(value = qty, onValueChange = { qty = it }, label = { Text("Jumlah Voucher") }, singleLine = true)
                OutlinedTextField(value = price, onValueChange = { price = it }, label = { Text("Harga Satuan (Rp)") }, singleLine = true)
                Text("Pilihan Karakter", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(charsetOptions) { (key, label) ->
                        FilterChip(
                            selected = charset == key,
                            onClick = { charset = key },
                            label = { Text(label, fontFamily = FontFamily.Monospace) }
                        )
                    }
                }
                Text(
                    text = "Contoh Kode: $sampleVoucher",
                    style = MaterialTheme.typography.bodySmall,
                    fontFamily = FontFamily.Monospace
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val q = qty.toIntOrNull()?.coerceAtLeast(1) ?: 1
                    val p = price.toLongOrNull()?.coerceAtLeast(0L) ?: 0L
                    onSave(
                        VoucherBatchEntity(
                            id = initial?.id ?: 0L,
                            date = date,
                            profileName = profileName.ifBlank { "default" },
                            batchNote = "",
                            quantity = q,
                            unitPrice = p,
                            totalAmount = q * p
                        )
                    )
                }
            ) { Text("Simpan") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Batal") } }
    )
}

@Composable
private fun PppoeCustomerCrudDialog(
    initial: PppoeCustomerEntity?,
    profiles: List<PppoeProfileEntity>,
    onDismiss: () -> Unit,
    onSave: (PppoeCustomerEntity) -> Unit
) {
    var username by remember { mutableStateOf(initial?.username ?: "") }
    var customerName by remember { mutableStateOf(initial?.customerName ?: "") }
    var profileName by remember { mutableStateOf(initial?.profileName ?: profiles.firstOrNull()?.name ?: "default") }
    var fee by remember { mutableStateOf((initial?.monthlyFee ?: 150000L).toString()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial != null) "Edit Pelanggan PPPoE" else "Tambah Pelanggan PPPoE") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = username, onValueChange = { username = it }, label = { Text("Username PPPoE") }, singleLine = true)
                OutlinedTextField(value = customerName, onValueChange = { customerName = it }, label = { Text("Nama Pelanggan") }, singleLine = true)
                OutlinedTextField(value = profileName, onValueChange = { profileName = it }, label = { Text("Profil Paket") }, singleLine = true)
                OutlinedTextField(value = fee, onValueChange = { fee = it }, label = { Text("Tagihan Bulanan (Rp)") }, singleLine = true)
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (username.isNotBlank()) {
                        onSave(
                            PppoeCustomerEntity(
                                id = initial?.id ?: 0L,
                                username = username,
                                customerName = customerName.ifBlank { username },
                                profileName = profileName.ifBlank { "default" },
                                previousProfile = initial?.previousProfile ?: "",
                                monthlyFee = fee.toLongOrNull() ?: 150000L,
                                status = initial?.status ?: "normal",
                                paymentStatus = initial?.paymentStatus ?: "belum_bayar",
                                billingMonth = initial?.billingMonth?.ifBlank { monthIso() } ?: monthIso()
                            )
                        )
                    }
                }
            ) { Text("Simpan") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Batal") } }
    )
}

@Composable
private fun PppoeProfileCrudDialog(
    initial: PppoeProfileEntity?,
    onDismiss: () -> Unit,
    onSave: (PppoeProfileEntity) -> Unit
) {
    var name by remember { mutableStateOf(initial?.name ?: "") }
    var rateLimit by remember { mutableStateOf(initial?.rateLimit ?: "10M/10M") }
    var localAddr by remember { mutableStateOf(initial?.localAddress ?: "10.10.0.1") }
    var remotePool by remember { mutableStateOf(initial?.remotePool ?: "pppoe-pool") }
    var fee by remember { mutableStateOf((initial?.monthlyFee ?: 150000L).toString()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial != null) "Edit Profile PPPoE" else "Tambah Profile PPPoE") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Nama Profile") }, singleLine = true)
                OutlinedTextField(value = rateLimit, onValueChange = { rateLimit = it }, label = { Text("Rate Limit (10M/10M)") }, singleLine = true)
                OutlinedTextField(value = localAddr, onValueChange = { localAddr = it }, label = { Text("Local Address") }, singleLine = true)
                OutlinedTextField(value = remotePool, onValueChange = { remotePool = it }, label = { Text("Remote Pool") }, singleLine = true)
                OutlinedTextField(value = fee, onValueChange = { fee = it }, label = { Text("Tarif Bulanan (Rp)") }, singleLine = true)
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (name.isNotBlank()) {
                        onSave(
                            PppoeProfileEntity(
                                id = initial?.id ?: 0L,
                                name = name,
                                rateLimit = rateLimit,
                                localAddress = localAddr,
                                remotePool = remotePool,
                                monthlyFee = fee.toLongOrNull() ?: 150000L
                            )
                        )
                    }
                }
            ) { Text("Simpan") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Batal") } }
    )
}
