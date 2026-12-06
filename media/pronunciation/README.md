# 받아쓰기 빈칸 발음

고1~고3 받아쓰기 빈칸의 정답 단어를 소문자로 통일해 중복을 제거한 뒤 FFmpeg의 Flite 영어 음성(`slt`)으로 합성한 MP3입니다. 각 파일 이름은 받아쓰기 기능의 정답 단어와 같습니다. 재생 시 외부 음성 서비스에 연결할 필요가 없습니다.

새 빈칸 단어는 다음 명령으로 생성할 수 있습니다.

```sh
ffmpeg -f lavfi -i 'flite=voice=slt:text=example' \
  -af 'aresample=24000,apad=pad_dur=0.08' -c:a libmp3lame -b:a 32k example.mp3
```

[Flite 프로젝트](https://github.com/festvox/flite)
