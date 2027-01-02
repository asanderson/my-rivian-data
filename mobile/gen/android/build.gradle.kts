buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        classpath("com.android.tools.build:gradle:9.5.2")
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.10")
    }
    // The Android and Kotlin plugins and what they pull in: buildscript-gradle.lockfile.
    // app/build.gradle.kts says how the locks are checked and rewritten.
    dependencyLocking {
        lockAllConfigurations()
        lockMode = LockMode.STRICT
    }
}

allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

tasks.register("clean").configure {
    delete("build")
}

