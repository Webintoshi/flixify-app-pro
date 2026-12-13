#include <QtTest>
#include <stdexcept>
#include "catalog.h"
#include "session_store.h"
#include <QTemporaryDir>
#include <QFile>
class CatalogTest : public QObject {
    Q_OBJECT
private slots:
    void turkishSearchMatchesAllCatalogEntries() {
        QCOMPARE(Catalog::search(QString::fromUtf8("İSTANBUL ışıĞı ÇÖŞÜ")), QString("istanbulisigicosu"));
        QVariantList rows;
        for (int i=1;i<=900;i++) rows.append(QVariantMap{{"id",QString::number(i)},{"kind","series"},{"title",i==900?QString::fromUtf8("Işık İstanbul"):QString("Dizi %1").arg(i)},{"scope","a:v"}});
        auto filtered=Catalog::filter(rows,"isik istanbul",{},{});
        QCOMPARE(filtered.size(),1); QCOMPARE(filtered.first().toMap().value("id").toString(),QString("900"));
    }
    void moviePolicyAndYearAreStrict() {
        QJsonArray groups{QJsonObject{{"category_id","1"},{"category_name","TR | Aksiyon (Yabancı)"}},QJsonObject{{"category_id","2"},{"category_name","Adult"}}};
        QJsonArray rows{QJsonObject{{"stream_id",1},{"name","Film (2026)"},{"category_id","1"},{"container_extension","MKV"}},QJsonObject{{"stream_id",2},{"name","Blocked"},{"category_id","2"},{"container_extension","mp4"}},QJsonObject{{"stream_id",3},{"name","Conflict (2026)"},{"year",2025},{"release_year",2026},{"category_id","1"},{"container_extension","mp4"}}};
        auto result=Catalog::parse("movie",rows,groups,"account:v"); QCOMPARE(result.size(),2);
        QCOMPARE(result.first().toMap().value("releaseYear").toInt(),2026); QCOMPARE(result.last().toMap().value("releaseYear").toInt(),0);
    }
    void boundNativeMovieGroupsRequireProviderPrefixAndExactName() {
        const QStringList names{"TR | ANİMASYON", "TR|YABANCI BİLİM KURGU", "DE | ANIMASYON",
                                "TR | ANIMASYON +18", "ANIMASYON", "TR | ANIMASYON | HD", "TR | Aksiyon (Yabancı)"};
        QJsonArray groups, rows;
        for (int i=0; i<names.size(); ++i) {
            groups.append(QJsonObject{{"category_id",i+1},{"category_name",names.at(i)}});
            rows.append(QJsonObject{{"stream_id",i+1},{"category_id",i+1},{"name","Film"},{"container_extension","mp4"}});
        }
        groups.append(groups.at(0));
        QCOMPARE(Catalog::nativeMovieGroups(groups), QStringList({"1","2"}));
        const auto native = Catalog::parse("movie",rows,groups,"a:v",true);
        QCOMPARE(native.size(),2);
        QCOMPARE(native.last().toMap().value("id").toString(),QString("2"));
        const auto legacy = Catalog::parse("movie",rows,groups,"a:v");
        QCOMPARE(legacy.last().toMap().value("id").toString(),QString("7"));
        groups.append(QJsonObject{{"category_id","1"},{"category_name","TR | Aile"}});
        QVERIFY_THROWS_EXCEPTION(std::runtime_error, Catalog::nativeMovieGroups(groups));
        QVERIFY_THROWS_EXCEPTION(std::runtime_error, Catalog::parse("movie",rows,groups,"a:v",true));
    }
    void boundNativeMovieLanguageAndIdentity() {
        const QJsonArray groups{QJsonObject{{"category_id",1},{"category_name","TR | SERİ FİLMLER"}},
                                QJsonObject{{"category_id",2},{"category_name","TR | HBOMAX FILM"}}};
        auto film = [](int stream, int group, const QString &title) {
            return QJsonObject{{"stream_id",stream},{"category_id",group},{"name",title},{"container_extension","mp4"}};
        };
        const QString title = "Film Bölüm 2 - 2011";
        auto dubbed = film(201,2,title + " [HD]");
        dubbed["tmdb_id"] = 45;
        dubbed["audio_tracks"] = QJsonArray{QJsonObject{{"tags",QJsonObject{{"language","tur"}}}}};
        auto foreign = film(103,1,"Yabancı - 2020");
        foreign["audio_language"] = "deu";
        auto first = film(108,1,"Aynı İsim - 2000"), second = film(109,1,"Aynı İsim - 2000");
        first["tmdb_id"] = 10;
        second["tmdb_id"] = 11;
        const QJsonArray rows{film(101,1,title), dubbed, film(102,1,"Diğer [Altyazılı]"), foreign,
                              film(105,1,"Film Bölüm 1 - 2010"), first, second, film(110,1,"Aynı İsim - 2020")};
        QJsonArray reversed;
        for (const auto &row : rows) reversed.prepend(row);
        for (const auto &input : {rows,reversed}) {
            const auto result = Catalog::parse("movie",input,groups,"a:v",true);
            QCOMPARE(result.size(),5);
            QCOMPARE(Catalog::categories(result,false).size(),2);
            QCOMPARE(Catalog::filter(result,{},"1",{}).size(),5);
            const auto other = Catalog::filter(result,{},"2",{});
            QCOMPARE(other.size(),1);
            const auto selected = other.first().toMap();
            QCOMPARE(selected.value("id").toString(),QString("201"));
            QCOMPARE(selected.value("releaseYear").toInt(),2011);
            QCOMPARE(selected.value("movieAliases").toMap().value("101").toString(),QString("mp4"));
        }
    }
    void boundNativeRemainsGeneralAudienceOnly() {
        const QJsonArray groups{QJsonObject{{"category_id",1},{"category_name","TR | Aile"}},
                                QJsonObject{{"category_id",2},{"category_name","XXX | ADULTS +18"}}};
        for (const auto &kind : QStringList{"live","series","movie"}) {
            QJsonArray rows;
            for (int i=1; i<=4; ++i) {
                rows.append(QJsonObject{{"stream_id",i},{"series_id",i},{"name",i==4 ? "+18" : "Başlık"},
                    {"is_adult",i==3 ? "1" : "0"},{"category_id",i==2 ? 2 : 1},{"container_extension","mp4"}});
            }
            const auto result = Catalog::parse(kind,rows,groups,"a:v",true);
            QCOMPARE(result.size(),1);
            QCOMPARE(result.first().toMap().value("id").toString(),QString("1"));
        }
    }
    void livePrefersFhdAndKeepsCountryIsolation() {
        QJsonArray groups{QJsonObject{{"category_id","1"},{"category_name","TR | Ulusal"}},QJsonObject{{"category_id","2"},{"category_name","DE | Ulusal"}}};
        QJsonArray rows;
        for(auto row : QList<QPair<QString,QString>>{{"1","TR | TRT 1 HD"},{"2","TR | TRT 1 FHD"},{"3","TR | TRT 1 FHD HEVC"},{"4","DE | TRT 1 FHD"},{"5","TR | TRT 4K"},{"6",QString::fromUtf8("TR | TRT 1 ꜰʜᴅ")}}) rows.append(QJsonObject{{"stream_id",row.first},{"name",row.second},{"category_id",row.first=="4"?"2":"1"}});
        auto result=Catalog::curateLive(Catalog::parse("live",rows,groups,"a:v"),{});
        QCOMPARE(result.size(),2); QCOMPARE(result.first().toMap().value("id").toString(),QString("2")); QCOMPARE(result.first().toMap().value("title").toString(),QString("TRT 1"));
        result=Catalog::curateLive(Catalog::parse("live",rows,groups,"a:v"),{"2","6"}); QCOMPARE(result.first().toMap().value("id").toString(),QString("1"));
    }
    void categoryAndCountryIntersect() {
        QVariantList rows{QVariantMap{{"kind","live"},{"title","TRT"},{"countryID","tr"},{"liveCategoryID","national"}},QVariantMap{{"kind","live"},{"title","Spor"},{"countryID","tr"},{"liveCategoryID","sports"}},QVariantMap{{"kind","live"},{"title","Sport"},{"countryID","de"},{"liveCategoryID","sports"}}};
        QCOMPARE(Catalog::filter(rows,{},"sports","tr").size(),1);
    }
    void mixedCategoriesAndTitleOnlySearch() {
        const QVariantList items{
            QVariantMap{{"id","2"},{"kind","series"},{"categoryID","2"},{"categoryName","DE | Diziler"},{"title","Rooster"}},
            QVariantMap{{"id","1"},{"kind","movie"},{"categoryID","1"},{"categoryName","TR | FİLMLER"},{"title","Işık"}},
            QVariantMap{{"id","3"},{"kind","live"},{"categoryID","3"},{"categoryName","TR | ULUSAL"},{"liveCategoryID","national"},{"title","TRT 1"}}
        };
        const auto categories = Catalog::categories(items,false);
        QCOMPARE(categories.size(),6);
        QCOMPARE(categories.first().toMap().value("id").toString(),QString("@kind/live"));
        QCOMPARE(categories.at(1).toMap().value("id").toString(),QString("@kind/movie"));
        QCOMPARE(categories.at(2).toMap().value("id").toString(),QString("@kind/series"));
        for (const auto &v : categories) {
            auto c = v.toMap();
            QCOMPARE(Catalog::filter(items,{},c.value("id").toString(),{}).size(),c.value("count").toInt());
        }
        QCOMPARE(Catalog::filter(items,"isik","@kind/movie",{}).size(),1);
        QVERIFY(Catalog::filter(items,"Filmler","@kind/movie",{}).isEmpty());
        QVERIFY(Catalog::filter(items,"TRT","@kind/series",{}).isEmpty());
        QCOMPARE(Catalog::filter(items,"trt1","@live/category/national",{}).size(),1);
    }
    void channelsAreCountedAfterSelectionAndKeepMacLineup() {
        QJsonArray groups{QJsonObject{{"category_id",1},{"category_name","TR | Ulusal"}},
                          QJsonObject{{"category_id",2},{"category_name","DE | Sport"}}};
        QJsonArray rows;
        int id=1;
        for (const auto &name : QStringList{"ATV FHD","Star TV","TRT 1 HD","Kanal D HD","TRT 1 FHD","TRT Spor","NOW","Show TV"})
            rows.append(QJsonObject{{"stream_id",id++},{"category_id",1},{"name",name}});
        rows.append(QJsonObject{{"stream_id",99},{"category_id",2},{"name","DE | Sport 1 HD"}});
        const auto channels = Catalog::curateLive(Catalog::parse("live",rows,groups,"a:v"),{});
        const auto national = Catalog::filter(channels,{},"national","tr");
        QStringList names;
        for (const auto &v : national) names.append(v.toMap().value("title").toString());
        const QStringList expected{"TRT 1","Kanal D","Star TV","ATV","Show TV","NOW"};
        QCOMPARE(names,expected);
        QCOMPARE(national.first().toMap().value("countryTitle").toString(),QString("Türkiye"));
        const auto tr = Catalog::categories(channels,true,"tr");
        QCOMPARE(tr.first().toMap().value("count").toInt(),6);
        QCOMPARE(tr.last().toMap().value("count").toInt(),1);
        const auto de = Catalog::categories(channels,true,"de");
        QCOMPARE(de.size(),1);
        QCOMPARE(de.first().toMap().value("id").toString(),QString("sports"));
        QCOMPARE(Catalog::countries(channels).first().toMap().value("count").toInt(),7);
        QCOMPARE(Catalog::filter(channels,"trt1fhd","national","tr").size(),1);
    }
    void homePicksAreStableCoveredAndAbsentFromRails() {
        QVariantList items;
        for (int i=1;i<=24;++i) {
            items.append(QVariantMap{{"id",QString::number(i)},{"kind",i%2?"movie":"series"},
                {"title",QString("Film %1").arg(i)},{"releaseYear",2026},
                {"categoryName",QString("Grup %1").arg(i%3)},{"artworkURL",i%4?"https://example.com/cover":""}});
        }
        const auto result=Catalog::presentation("home",items,1754000000000LL);
        QCOMPARE(result, Catalog::presentation("home",items,1754000000000LL));
        const auto heroes=result.value("heroes").toList();
        QCOMPARE(heroes.size(),5);
        QCOMPARE(result.value("hero").toMap(),heroes.first().toMap());
        QSet<QString> ids;
        for (const auto &v : heroes) {
            QVERIFY(!v.toMap().value("artworkURL").toString().isEmpty());
            ids.insert(Catalog::key(v.toMap()));
        }
        for (const auto &s : result.value("shelves").toList()) {
            for (const auto &v : s.toMap().value("items").toList()) {
                QVERIFY(!ids.contains(Catalog::key(v.toMap())));
                ids.insert(Catalog::key(v.toMap()));
            }
        }
        QCOMPARE(ids.size(),24);
        const auto favorites = Catalog::shelves("favorites",items,1754000000000LL);
        QCOMPARE(favorites.size(),2);
        QCOMPARE(favorites.first().toMap().value("title").toString(),QString("Filmler"));
    }
    void onlyAudienceAppropriateItemsAndValidatedRatings() {
        QJsonArray groups{QJsonObject{{"category_id",1},{"category_name","TR | Diziler"}},
                          QJsonObject{{"category_id",2},{"category_name","DE | 18+"}}};
        QJsonArray rows{QJsonObject{{"series_id",1},{"name","Dizi"},{"category_id",1},{"imdb_rating","8,4"}},
                        QJsonObject{{"series_id",2},{"name","Dizi 2"},{"category_id",1},{"rating",false},{"rating_5based",4}},
                        QJsonObject{{"series_id",3},{"name","Dizi 3"},{"category_id",1},{"is_adult",1}},
                        QJsonObject{{"series_id",4},{"name","Dizi 4"},{"category_id",2}}};
        const auto result=Catalog::parse("series",rows,groups,"a:v");
        QCOMPARE(result.size(),2);
        QCOMPARE(result.first().toMap().value("rating").toDouble(),8.4);
        QVERIFY(result.first().toMap().value("ratingIsIMDb").toBool());
        QCOMPARE(result.last().toMap().value("rating").toDouble(),8.0);
        QVERIFY(!result.last().toMap().value("ratingIsIMDb").toBool());
    }
    void programmeGuideHandlesProviderTimeAndTitleVariants() {
        const QJsonObject plain{{"title","Akşam Haberleri"},{"start","2026-01-01T00:00:00Z"},{"end","2026-01-01T01:00:00Z"}};
        const QJsonObject encoded{{"title",QString::fromLatin1(QByteArray("Belgesel").toBase64())},
            {"start_timestamp","1767229200000"},{"end_timestamp","1767232800"}};
        const auto rows = Catalog::epg(QJsonObject{{"epg_listings",QJsonArray{encoded,plain,plain}}});
        QCOMPARE(rows.size(),2);
        QCOMPARE(rows.at(0).toMap().value("title").toString(),QString("Akşam Haberleri"));
        QCOMPARE(rows.at(1).toMap().value("title").toString(),QString("Belgesel"));
        QCOMPARE(rows.at(1).toMap().value("startsAt").toLongLong(),1767229200000LL);
        QCOMPARE(rows.at(1).toMap().value("endsAt").toLongLong(),1767232800000LL);
    }
    void cachePartitionsSourcesAndRejectsExpiry() {
        QTemporaryDir dir; MetadataStore cache(dir.path());
        cache.write("account:v1","catalog",QVariantList{QVariantMap{{"id","1"}}},10000,1000);
        QVERIFY(cache.read("account:v2","catalog",10000,2000).isNull());
        QCOMPARE(cache.read("account:v1","catalog",10000,2000).toList().size(),1);
        QVERIFY(cache.read("account:v1","catalog",2000,2000).isNull());
    }
    void progressSeparatesSourcesAndClearsCompletion() {
        QTemporaryDir dir; MetadataStore store(dir.path());
        QVariantMap a{{"id","1"},{"kind","episode"},{"seriesID","9"},{"scope","a:v1"}};
        store.saveProgress(a,30000,100000,1000); QCOMPARE(store.position(a),30000);
        auto b=a;b["scope"]="a:v2"; QCOMPARE(store.position(b),0);
        store.saveProgress(a,96000,100000,2000); QCOMPARE(store.position(a),0);
    }
    void seriesOrderingAndMalformedArtwork() {
        QVariantMap parent{{"id","9"},{"kind","series"},{"scope","a:v"}};
        QJsonObject raw{{"episodes",QJsonObject{{"2",QJsonArray{QJsonObject{{"id","22"},{"season",2},{"episode_num",1},{"container_extension","mp4"}}}},{"1",QJsonArray{QJsonObject{{"id","11"},{"season",1},{"episode_num",2},{"container_extension","mkv"}}}}}}};
        auto detail=Catalog::series(raw,parent);auto episodes=Catalog::episodes(detail);
        QCOMPARE(episodes.size(),2);QCOMPARE(episodes.first().toMap().value("id").toString(),QString("11"));
        QVERIFY(Catalog::artwork("https://host/a?password=private").isEmpty());QVERIFY(Catalog::id(QJsonValue(true)).isEmpty());
    }
    void windowsVaultEncryptsAndRejectsTampering() {
#ifdef Q_OS_WIN
        QTemporaryDir dir;SessionStore vault(dir.path());StoredSession tokens{"fixture-access-token","fixture-refresh-token","fixture-account","TEST"};QVERIFY(vault.save(tokens));QCOMPARE(vault.load().accountID,QString("fixture-account"));QFile file(dir.path()+"/session.bin");QVERIFY(file.open(QIODevice::ReadOnly));auto bytes=file.readAll();file.close();QVERIFY(!bytes.contains("fixture-access-token"));QVERIFY(!bytes.contains("fixture-refresh-token"));QVERIFY(file.open(QIODevice::WriteOnly|QIODevice::Truncate));QVERIFY(file.write("corrupt protected payload")>0);file.close();QVERIFY(!vault.load().valid());vault.clear();QVERIFY(!QFile::exists(file.fileName()));
#else
        QSKIP("DPAPI behavioral verification requires Windows.");
#endif
    }

};
QTEST_GUILESS_MAIN(CatalogTest)
#include "catalog_test.moc"
