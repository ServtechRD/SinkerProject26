package com.sinker.app.repository;

import com.sinker.app.entity.SalesForecast;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface SalesForecastRepository extends JpaRepository<SalesForecast, Integer> {

    List<SalesForecast> findByMonthAndChannel(String month, String channel);

    @Modifying
    @Query("DELETE FROM SalesForecast sf WHERE sf.month = :month AND sf.channel = :channel")
    void deleteByMonthAndChannel(@Param("month") String month, @Param("channel") String channel);

    @Modifying
    @Query("DELETE FROM SalesForecast sf WHERE sf.month = :month AND sf.channel = :channel AND sf.version = :version")
    void deleteByMonthAndChannelAndVersion(@Param("month") String month, @Param("channel") String channel, @Param("version") String version);

    /** 只刪業務上傳資料，保留生管表單版本（form_v*） */
    @Modifying
    @Query("DELETE FROM SalesForecast sf WHERE sf.month = :month AND sf.channel = :channel " +
           "AND sf.version NOT LIKE 'form_v%'")
    void deleteBusinessRowsByMonthAndChannel(@Param("month") String month, @Param("channel") String channel);

    /** 業務版本（排除 form_v*），新到舊 */
    @Query("SELECT DISTINCT sf.version FROM SalesForecast sf " +
           "WHERE sf.month = :month AND sf.channel = :channel AND sf.version NOT LIKE 'form_v%' " +
           "ORDER BY sf.version DESC")
    List<String> findDistinctBusinessVersionsByMonthAndChannel(@Param("month") String month, @Param("channel") String channel);

    int countByMonthAndChannel(String month, String channel);

    /** 業務單筆新增的重複檢查：只看業務列，不含生管表單版本（form_v*） */
    @Query("SELECT COUNT(sf) > 0 FROM SalesForecast sf WHERE sf.month = :month AND sf.channel = :channel " +
           "AND sf.productCode = :productCode AND sf.version NOT LIKE 'form_v%'")
    boolean existsBusinessRow(@Param("month") String month, @Param("channel") String channel,
                              @Param("productCode") String productCode);

    // Query methods for T017
    List<SalesForecast> findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(
            String month, String channel, String version);

    // 以下「最新版本／版本清單」為業務端用，排除生管表單版本（form_v*）
    @Query("SELECT sf FROM SalesForecast sf WHERE sf.month = :month AND sf.channel = :channel " +
           "AND sf.version = (SELECT MAX(sf2.version) FROM SalesForecast sf2 " +
           "WHERE sf2.month = :month AND sf2.channel = :channel AND sf2.version NOT LIKE 'form_v%') " +
           "ORDER BY sf.category ASC, sf.spec ASC, sf.productCode ASC")
    List<SalesForecast> findLatestByMonthAndChannel(@Param("month") String month, @Param("channel") String channel);

    @Query("SELECT DISTINCT sf.version FROM SalesForecast sf " +
           "WHERE sf.month = :month AND sf.channel = :channel AND sf.version NOT LIKE 'form_v%' " +
           "ORDER BY sf.version DESC")
    List<String> findDistinctVersionsByMonthAndChannel(@Param("month") String month, @Param("channel") String channel);

    @Query("SELECT COUNT(sf) FROM SalesForecast sf WHERE sf.month = :month AND sf.channel = :channel AND sf.version = :version")
    Integer countByMonthAndChannelAndVersion(@Param("month") String month, @Param("channel") String channel, @Param("version") String version);

    @Query("SELECT MAX(sf.updatedAt) FROM SalesForecast sf WHERE sf.month = :month AND sf.channel = :channel AND sf.version = :version")
    java.time.LocalDateTime findMaxUpdatedAtByMonthAndChannelAndVersion(@Param("month") String month, @Param("channel") String channel, @Param("version") String version);

    // Query methods for T020 - Integration
    @Query("SELECT sf FROM SalesForecast sf WHERE sf.month = :month AND sf.version = :version")
    List<SalesForecast> findByMonthAndVersion(@Param("month") String month, @Param("version") String version);

    @Query("SELECT DISTINCT sf.version FROM SalesForecast sf WHERE sf.month = :month")
    List<String> findDistinctVersionsByMonthUnordered(@Param("month") String month);

    /**
     * 某月全部版本，新到舊：生管版本 form_vN 在前並依 N 數值遞減（字串排序會讓 form_v10 排在 form_v9 之後），
     * 業務版本（時間戳記）在後並依字串遞減。
     */
    default List<String> findDistinctVersionsByMonth(String month) {
        List<String> versions = new java.util.ArrayList<>(findDistinctVersionsByMonthUnordered(month));
        versions.sort(VERSION_NEWEST_FIRST);
        return versions;
    }

    java.util.Comparator<String> VERSION_NEWEST_FIRST = (a, b) -> {
        Integer na = formVersionNo(a);
        Integer nb = formVersionNo(b);
        if (na != null && nb != null) return Integer.compare(nb, na);
        if (na != null) return -1;
        if (nb != null) return 1;
        return b.compareTo(a);
    };

    /** form_vN 的 N；非生管版本回 null */
    static Integer formVersionNo(String version) {
        if (version == null || !version.startsWith("form_v")) return null;
        try {
            return Integer.parseInt(version.substring("form_v".length()));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    @Query("SELECT sf FROM SalesForecast sf WHERE sf.month = :month AND sf.formVersionNo = :formVersionNo " +
           "ORDER BY sf.channel ASC, sf.category ASC, sf.spec ASC, sf.productCode ASC")
    List<SalesForecast> findByMonthAndFormVersionNoOrderByChannelCategorySpecProductCode(
            @Param("month") String month, @Param("formVersionNo") Integer formVersionNo);

    @Modifying
    @Query("UPDATE SalesForecast sf SET sf.formVersionNo = :formVersionNo " +
           "WHERE sf.month = :month AND sf.channel = :channel AND sf.version = :version")
    void setFormVersionNoForMonthChannelVersion(
            @Param("month") String month, @Param("channel") String channel,
            @Param("version") String version, @Param("formVersionNo") Integer formVersionNo);

    /** 各通路業務最後上傳時間（排除生管 form_v* 版本） */
    @Query("SELECT sf.channel, MAX(sf.createdAt) FROM SalesForecast sf " +
           "WHERE sf.month = :month AND sf.version NOT LIKE 'form_v%' GROUP BY sf.channel")
    List<Object[]> findLastUploadAtByChannel(@Param("month") String month);
}
