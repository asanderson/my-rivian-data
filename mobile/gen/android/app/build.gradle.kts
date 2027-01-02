import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// Every APK is signed. Development builds use a throwaway key written by
// scripts/android-dev-key.mjs; release candidates use the maintainer's keystore.
val keystoreProperties = Properties().apply {
    val propFile = rootProject.file("keystore.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// "development" (default) is a separate app that never replaces a release candidate.
val channel = System.getenv("RIVIAN_ANDROID_CHANNEL") ?: "development"
require(channel == "development" || channel == "release") {
    "RIVIAN_ANDROID_CHANNEL must be development or release"
}

android {
    compileSdk = 37
    namespace = "org.myriviandata.app"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "org.myriviandata.app"
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
        if (channel == "development") {
            applicationIdSuffix = ".dev"
        }
        manifestPlaceholders["appLabel"] =
            if (channel == "development") "My Rivian Data Dev" else "My Rivian Data"
        manifestPlaceholders["sampleLabel"] =
            if (channel == "development") "My Rivian Data Dev (Sample)" else "My Rivian Data (Sample)"
    }
    signingConfigs {
        create("release") {
            if (keystoreProperties.containsKey("storeFile")) {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("password")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("password")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            signingConfig = signingConfigs.getByName("release")
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

// There is no unsigned release path, and a key is used only for the channel it names:
// fail before packaging or signing without a matching keystore.properties.
val signingProblem: String? = when {
    !keystoreProperties.containsKey("storeFile") ->
        "keystore.properties is missing. Run node scripts/android-dev-key.mjs for a development build."
    keystoreProperties.getProperty("channel") != channel ->
        "keystore.properties has channel=${keystoreProperties.getProperty("channel") ?: "(not set)"}, " +
            "but this build's channel is $channel. They must match."
    else -> null
}
val releasePackaging = Regex("(assemble|bundle|package).*Release|(package|sign).*ReleaseBundle")
tasks.matching { releasePackaging.matches(it.name) }.configureEach {
    // A local copy keeps the script object out of the configuration cache.
    val problem = signingProblem
    doFirst {
        if (problem != null) {
            throw GradleException(problem)
        }
    }
}

// A debug build is debuggable, allows cleartext and uses the default debug key, so it
// must never carry the release application ID.
val debugPackaging = Regex("(assemble|bundle|package).*Debug|(package|sign).*DebugBundle")
tasks.matching { debugPackaging.matches(it.name) }.configureEach {
    val releaseChannel = channel == "release"
    doFirst {
        if (releaseChannel) {
            throw GradleException("Debug builds are not available in the release channel.")
        }
    }
}

apply(from = file("tauri.build.gradle.kts"))
