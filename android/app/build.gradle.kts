plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val gitCommit: String = (project.findProperty("GIT_COMMIT") as? String)
    ?.takeIf { it.isNotBlank() }
    ?: "unknown"

val releaseStoreFilePath: String? = (project.findProperty("RELEASE_STORE_FILE") as? String)
    ?.takeIf { it.isNotBlank() }
    ?: System.getenv("RELEASE_STORE_FILE")?.takeIf { it.isNotBlank() }
val releaseStorePassword: String = (project.findProperty("RELEASE_STORE_PASSWORD") as? String)
    ?: System.getenv("RELEASE_STORE_PASSWORD")
    ?: "wobkot123"
val releaseKeyAlias: String = (project.findProperty("RELEASE_KEY_ALIAS") as? String)
    ?: System.getenv("RELEASE_KEY_ALIAS")
    ?: "wobkot"
val releaseKeyPassword: String = (project.findProperty("RELEASE_KEY_PASSWORD") as? String)
    ?: System.getenv("RELEASE_KEY_PASSWORD")
    ?: releaseStorePassword

android {
    namespace = "com.wobkot.mobile"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.wobkot.mobile"
        minSdk = 30
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField("String", "GIT_COMMIT", "\"$gitCommit\"")
    }

    signingConfigs {
        if (releaseStoreFilePath != null && file(releaseStoreFilePath).exists()) {
            create("release") {
                storeFile = file(releaseStoreFilePath)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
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
        viewBinding = true
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.constraintlayout:constraintlayout:2.1.4")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.4")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("com.google.zxing:core:3.5.3")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
