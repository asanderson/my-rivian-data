// The classpath of the plugins below: buildscript-gradle.lockfile.
buildscript {
    dependencyLocking {
        lockAllConfigurations()
        lockMode = LockMode.STRICT
    }
}

plugins {
    `kotlin-dsl`
}

// What this project compiles and runs with: gradle.lockfile.
dependencyLocking {
    lockAllConfigurations()
    lockMode = LockMode.STRICT
}

gradlePlugin {
    plugins {
        create("pluginsForCoolKids") {
            id = "rust"
            implementationClass = "RustPlugin"
        }
    }
}

repositories {
    google()
    mavenCentral()
}

dependencies {
    compileOnly(gradleApi())
    implementation("com.android.tools.build:gradle:9.5.2")
}

