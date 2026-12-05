plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
}

android {
    namespace = "com.miniautodialer.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.miniautodialer.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 15
        versionName = "1.2.9"
    }

    // The ONE key every published APK is signed with (CI decodes it from the secret
    // ANDROID_RELEASE_KEYSTORE_BASE64). Android only installs an update signed with the
    // same key as the installed app, so a changing key = "conflicts with an existing package".
    // CI checks the result against signing-cert.sha256. Local builds without the env fall back
    // to the machine's debug key (fine for adb, never for distribution).
    val releaseKeystore = System.getenv("AD_KEYSTORE")?.takeIf { it.isNotBlank() }
    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = file(releaseKeystore)
                storeType = "pkcs12"
                storePassword = System.getenv("AD_KEYSTORE_PASSWORD")
                keyAlias = "autodialer"
                keyPassword = System.getenv("AD_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // Not debuggable (a debuggable, debug-certificate APK is what Play Protect flags).
            // R8 stays off: the release type has never shipped and can't be tried on a phone here.
            isMinifyEnabled = false
            isShrinkResources = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.navigation:navigation-compose:2.8.5")
    implementation("androidx.documentfile:documentfile:1.0.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.work:work-runtime-ktx:2.9.1")

    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")

    testImplementation("junit:junit:4.13.2")
}
