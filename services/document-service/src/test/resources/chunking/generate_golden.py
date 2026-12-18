"""Regenerate synthetic cl100k_base counts with OpenAI tiktoken==0.12.0."""
import json
from pathlib import Path
import unicodedata
import tiktoken

assert tiktoken.__version__ == '0.12.0'
samples = [
    '', 'hello world', 'Tiếng Việt có dấu',
    unicodedata.normalize('NFD', 'Tiếng Việt có dấu'),
    'English: the quick brown fox.', '中文 日本語 한국어 العربية',
    '😀👩🏽‍💻🚀', '∑ x² + y = √π', 'OCR: l0rem_1psum漢字' * 5,
    'unspaced0123456789' * 8, 'hello <|endoftext|> world',
    '<|fim_prefix|><|fim_middle|><|fim_suffix|>', '\r\n\t spaces  ',
]
encoding = tiktoken.get_encoding('cl100k_base')
fixture = {'source': 'OpenAI tiktoken 0.12.0 cl100k_base encode_ordinary',
           'samples': [{'text': s, 'count': len(encoding.encode_ordinary(s))} for s in samples]}
Path(__file__).with_name('cl100k-golden.json').write_text(
    json.dumps(fixture, ensure_ascii=True, indent=2) + '\n', encoding='utf-8')
