Pod::Spec.new do |s|
  s.name           = 'MiruViewer'
  s.version        = '1.0.0'
  s.summary        = 'Shows a body and the clothes on it with RealityKit'
  s.author         = ''
  s.homepage       = 'https://github.com/MichaelAdderley/miru'
  s.platforms      = { :ios => '26.0' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
