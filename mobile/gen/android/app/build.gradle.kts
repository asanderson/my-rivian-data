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

// Dependency lock and checksums.
//
// Gradle resolves this project to exactly the versions in gradle.lockfile, and accepts
// only files whose SHA-256 is in ../gradle/verification-metadata.xml; otherwise the
// build fails. :tauri-android, which the Tauri CLI takes from the tauri crate, the build
// scripts and buildSrc have locks of their own: ../tauri-android.lockfile,
// ../buildscript-gradle.lockfile and the two in ../buildSrc.
//
// No lock covers:
// - implementationDependenciesMetadata, see below;
// - what the Android plugin resolves outside named configurations, such as aapt2.
// Their files still need a checksum. Only source and Javadoc archives (*-sources.jar,
// *-javadoc.jar), which are for an IDE to show, are trusted by name without one.
//
// To change a dependency or the tauri crate, run scripts/android-build.mjs once, which
// writes the files that settings.gradle and this script include, then edit the version
// and run, in mobile/gen/android:
//
//   ./gradlew --write-locks --write-verification-metadata sha256 :app:dependencies \
//       :tauri-android:dependencies :app:assembleUniversalRelease \
//       -x :app:rustBuildUniversalRelease
//   node ../../../scripts/android-notices.mjs
//
// Review what that changes, and remove the checksums of versions no longer used:
// Gradle keeps them.
//
// The checksums were written on Linux. Another host needs its own build of aapt2,
// which has no checksum here yet: run the same Gradle command there and commit what
// it adds.
dependencyLocking {
    lockAllConfigurations()
    lockMode = LockMode.STRICT
}
project(":tauri-android") {
    dependencyLocking {
        lockAllConfigurations()
        lockMode = LockMode.STRICT
        // Its own directory is in the Cargo registry, outside this repository.
        lockFile = rootProject.file("tauri-android.lockfile")
    }
}
// A Kotlin Multiplatform helper that no build uses. It cannot resolve an Android library
// project such as :tauri-android, so it can have no lock state.
configurations.matching { it.name == "implementationDependenciesMetadata" }.configureEach {
    resolutionStrategy.deactivateDependencyLocking()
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
