package com.wobkot.mobile

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import com.wobkot.mobile.databinding.ActivityMainBinding

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        binding.tvBuildInfo.text = getString(R.string.build_info_placeholder, BuildConfig.GIT_COMMIT)
    }
}
