# Robin keyword model

The [sherpa-onnx GigaSpeech Zipformer release](https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2) supplies the tokens and the three int8 models.
The [model card](https://www.modelscope.cn/models/pkufool/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01) specifies Apache License 2.0.
OpenRobin uses shorter filenames for the models and supplies its own keywords.txt.
See LICENSE.txt for the license.

The [Silero voice activity detector](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx) identifies speech after the chime.
The [Silero team](https://github.com/snakers4/silero-vad) supplies it under the MIT license. See SILERO-LICENSE.txt.
