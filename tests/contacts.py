from refresh import extra
assert extra({'phone':'8 (495) 123-45-67; +7 495 1234567','contact:mobile':'+79991234567'}) == ['tel:+74951234567','tel:+79991234567']
assert extra({'contact:email':'Sales@Cafe.TEST;invalid','phone':'123-45-67'}) == ['mailto:sales@cafe.test']
assert not extra({'phone':'+7 999 000 00 00','email':'abc@test.ru?cc=user@test.ru','whatsapp':'+79991234567'})
print('PASS: regional numbers, invalid contacts, duplicates and mail')
