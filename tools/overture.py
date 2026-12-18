"""Prepare a separate Overture Maps Places layer from local GeoParquet partitions.

python tools/overture.py /path/to/ru-places --release 2026-12-16 --output /tmp/places
Input is the public release (or its row groups filtered to addresses.country=RU).
No search queries, account credentials or customer information are sent out.
"""
import argparse
from datetime import date
import gzip
import json
from pathlib import Path
import re
from discover import VETS, PETS, vet_name_ok
from quality import date_value, site_risk, identifiers, PROVIDERS

# Use a specific taxonomy type before falling back to the basic category.
TYPES = {
    VETS:'veterinarian',
    PETS:'pet_store pet_groomer pet_boarding pet_breeder pet_sitting dog_trainer aquatic_pet_store animal_and_pet_store animal_or_pet_service',
    'Салоны красоты и SPA':'beauty_salon nail_salon hair_removal laser_hair_removal spa beauty_and_spa wellness_service massage_therapy sauna public_bath_house',
    'Парикмахерские и барбершопы':'hair_salon barber barber_shop hair_stylist',
    'Кафе и пекарни':'cafe coffee_shop tea_room coffee_roaster bakery dessert_shop ice_cream_shop casual_eatery fast_food_restaurant creperie bagel_shop donut_shop sandwich_shop',
    'Рестораны и бары':'bar restaurant lounge pub food_and_drink',
    'Автосервисы и мойки':'automotive_service automotive_repair car_wash auto_detailing tire_dealer_and_repair motorcycle_repair',
    'Цветы и садовые центры':'florist nursery_and_gardening_store garden_center flowers_and_gifts_store',
    'Фитнес и танцы':'gym fitness_studio dance_studio sport_or_fitness_facility sport_or_recreation_club swimming_pool yoga_studio martial_arts_school',
    'Клиники и стоматологии':'outpatient_care_facility dental_clinic dentist diagnostics_imaging_or_lab_service medical_clinic',
    'Отели и гостевые дома':'hotel lodging hostel motel campground inn bed_and_breakfast vacation_rental resort',
    'Одежда, обувь и ателье':'fashion_and_apparel_store tailor sewing_and_alterations second_hand_store bridal_shop',
    'Автозапчасти и мототехника':'vehicle_parts_store auto_dealer motorcycle_dealer bike_repair_maintenance bicycle_store',
    'Ремонт техники и электроника':'electronics_store it_service_and_computer_repair computer_repair mobile_phone_repair computer_hardware_company appliance_store',
    'Мебель, интерьер и товары для дома':'furniture_store home_goods_store interior_design lighting_store linen_store carpet_store',
    'Строительство и ремонт':'building_or_construction_service contractor hvac_service plumbing hardware_home_and_garden_store home_improvement_store roofing',
    'Фото, печать и реклама':'printing_service advertising_agency photographer photography_store photography_studio graphic_design',
    'Обучение, курсы и автошколы':'specialty_school language_school tutor driving_school music_school art_school tutoring_center dance_school',
    'Досуг и развлечения':'arts_and_entertainment art_gallery theatre_venue music_venue dance_club nightlife_venue movie_theater museum amusement_park escape_game bowling_alley',
    'Туризм, экскурсии и прокат':'travel_service sporting_goods_store travel_agency tour_operator boat_rental car_rental',
    'Юристы, бухгалтерия и недвижимость':'real_estate_service legal_service accountant accounting_service employment_agency law_firm',
    'Подарки, украшения и хобби':'jewelry_store arts_crafts_and_hobby_store books_music_and_video_store gift_shop toy_store bookstore',
    'Продукты и фермерские магазины':'food_and_beverage_store convenience_store grocery_store farmers_market',
    'Оптика, косметика и здоровье':'personal_care_and_beauty_store optician beauty_supply_store cosmetics_store',
    'Клининг и бытовые услуги':'laundry_service shoe_repair cleaning_service pool_cleaning home_cleaning locksmith',
    'Доставка и перевозки':'shipping_or_delivery_service b2b_transportation_and_storage_service taxi_service courier_service',
    'Тату, пирсинг и студии загара':'tattoo_and_piercing tattoo tanning_salon body_piercing',
    'Детские центры и товары':'child_care daycare kids_recreation_and_party baby_goods_store childrens_clothing_store',
    'Медиа и студии записи':'media_service recording_studio music_production film_production',
    'Клубы и коворкинги':'coworking_space internet_cafe social_club',
    'Производство и услуги для бизнеса':'manufacturer b2b_service wholesaler supplier_or_distributor security_service machine_shop business_consulting',
    'Аптеки':'pharmacy_and_drug_store pharmacy',
    'Магазины, торговые центры и рынки':'shopping shopping_mall department_store specialty_store',
    'Организация мероприятий':'event_or_party_service event_planning wedding_planning caterer',
}
LOOKUP={key:n for n,keys in TYPES.items() for key in keys.split()}
SKIP={'animal_shelter','pet_adoption','animal_rescue_service','horse_boarding','government_office','hospital','veterinary_pharmacy','school'}
LICENSES={'CDLA-Permissive-2.0','Apache-2.0','CC0-1.0'}


def sector(primary,basic,name):
    if primary in SKIP:return None
    kind=LOOKUP.get(primary) or LOOKUP.get(basic)
    if kind==VETS and (primary!='veterinarian' or not vet_name_ok(name)):return None
    return kind


def prepare(folder,release,output):
    import pyarrow.compute as pc
    import pyarrow.parquet as pq
    files=sorted(p for p in Path(folder).rglob('*') if p.suffix in ('.pq','.parquet'))
    if not files:raise ValueError('No Parquet partitions')
    output=Path(output)
    output.mkdir(exist_ok=True,parents=True)
    total=0
    count=0
    with gzip.open(output/'candidates.jsonl.gz','wt',compresslevel=2) as new, gzip.open(output/'conflicts.jsonl.gz','wt',compresslevel=2) as bad:
        for path in files:
            parts=pq.ParquetFile(path)
            cols=['id','taxonomy','basic_category','names.primary','addresses','bbox','websites','socials','phones','emails','brand.names.primary','operating_status','confidence','sources']
            for batch in parts.iter_batches(columns=cols,batch_size=16000):
                ads=batch.column('addresses')
                codes=pc.struct_field(pc.list_flatten(ads),'country')
                idx=pc.unique(pc.filter(pc.list_parent_indices(ads),pc.equal(codes,'RU')))
                if not len(idx):continue
                for r in batch.take(idx).to_pylist():
                    if not (r['addresses'] and r['addresses'][0]['country']=='RU' and r['names'] and r['bbox']):continue
                    a=r['addresses'][0]
                    name=' '.join((r['names']['primary'] or '').split())
                    x=round(r['bbox']['ymin']*1e5)
                    y=round(r['bbox']['xmin']*1e5)
                    if not name or not (41<=x/1e5<=82 and (y>=19e5 or y<=-165e5)):continue
                    if 32e5<y<36.7e5 and x<46.3e5:continue
                    total+=1
                    primary=(r['taxonomy'] or {}).get('primary')
                    t={'name':name,'website':';'.join(r['websites'] or []),
                       'phone':';'.join(r['phones'] or []),'email':';'.join(r['emails'] or []),
                       'social_media':';'.join(u for u in (r['socials'] or []) if re.search(r'(?:vk\.com|vk\.ru|t\.me|telegram\.me|whatsapp\.com|wa\.me)/',u,re.I))}
                    brand=((r.get('brand') or {}).get('names') or {}).get('primary') or ''
                    if site_risk(t) or r['operating_status'] not in (None,'open'):
                        bad.write(json.dumps([name,x,y,sorted(identifiers(t)),brand],ensure_ascii=False)+'\n')
                        continue
                    if (r['confidence'] or 0)<.70 or not a['locality'] or not r['sources']:continue
                    source=r['sources'][0]
                    if source['dataset'] not in PROVIDERS or source['license'] not in LICENSES:continue
                    modified=date_value(source['update_time'],release)
                    if not modified or (release-date.fromisoformat(modified)).days>365:continue
                    kind=sector(primary,r['basic_category'],name)
                    if not kind or len(name)>170 or not re.fullmatch('[a-f0-9-]{36}',r['id']):continue
                    addr=' '.join((a['freeform'] or '').split())
                    city=' '.join(a['locality'].split())
                    if len(addr)>245 or len(city)>76:continue
                    t['brand']=brand
                    item=['ov/'+r['id'],kind,city,addr,x,y,t,modified,source['dataset']]
                    new.write(json.dumps(item,ensure_ascii=False,separators=(',',':'))+'\n')
                    count+=1
    if not count:raise ValueError('No usable records')
    report={'release':release.isoformat(),'records':total,'candidates':count}
    (output/'release.json').write_text(json.dumps(report))
    print(report)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('folder')
    parser.add_argument('--release',type=date.fromisoformat,required=True)
    parser.add_argument('--output',required=True)
    args=parser.parse_args()
    prepare(args.folder,args.release,args.output)
