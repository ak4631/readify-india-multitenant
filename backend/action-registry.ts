import * as module0 from "@/server/actions/approval-queue.actions";
import * as module1 from "@/server/actions/attendance.actions";
import * as module2 from "@/server/actions/audit-logs.actions";
import * as module3 from "@/server/actions/bookings.actions";
import * as module4 from "@/server/actions/courses.actions";
import * as module5 from "@/server/actions/customer-support.actions";
import * as module6 from "@/server/actions/customers.actions";
import * as module7 from "@/server/actions/dashboard.actions";
import * as module8 from "@/server/actions/facilities.actions";
import * as module9 from "@/server/actions/geocoding.actions";
import * as module10 from "@/server/actions/library-occupancy.actions";
import * as module11 from "@/server/actions/library-seat-types.actions";
import * as module12 from "@/server/actions/listing-changes.actions";
import * as module13 from "@/server/actions/marketing.actions";
import * as module14 from "@/server/actions/member-approvals.actions";
import * as module15 from "@/server/actions/membership-activation.actions";
import * as module16 from "@/server/actions/membership-plans.actions";
import * as module17 from "@/server/actions/menu.actions";
import * as module18 from "@/server/actions/notifications.actions";
import * as module19 from "@/server/actions/page-data.actions";
import * as module20 from "@/server/actions/partners.actions";
import * as module21 from "@/server/actions/payment-settings.actions";
import * as module22 from "@/server/actions/pending-payments.actions";
import * as module23 from "@/server/actions/promotions.actions";
import * as module24 from "@/server/actions/reviews.actions";
import * as module25 from "@/server/actions/staff-attendance.actions";
import * as module26 from "@/server/actions/subscriptions.actions";
import * as module27 from "@/server/actions/support.actions";
import * as module28 from "@/server/actions/teachers.actions";
import * as module29 from "@/server/actions/trainers.actions";
import * as module30 from "@/server/actions/users.actions";
import * as module31 from "@/server/actions/vendor-categories.actions";
import * as module32 from "@/server/actions/vendor-facilities.actions";
import * as module33 from "@/server/actions/vendor-media.actions";
import * as module34 from "@/server/actions/vendor-schedule.actions";
import * as module35 from "@/server/actions/vendor-verification.actions";
import * as module36 from "@/server/actions/vendors.actions";
import * as module37 from "@/server/actions/workspace.actions";
export const actions: Record<string, (...args: never[]) => Promise<unknown>> = {
  "approval-queue.actions.listApprovalQueue": module0.listApprovalQueue,
  "attendance.actions.checkInByCode": module1.checkInByCode,
  "attendance.actions.checkOutVisit": module1.checkOutVisit,
  "audit-logs.actions.listAuditLogs": module2.listAuditLogs,
  "bookings.actions.listVendorBookings": module3.listVendorBookings,
  "bookings.actions.listWorkspaceBookings": module3.listWorkspaceBookings,
  "bookings.actions.listBookingListingOptions": module3.listBookingListingOptions,
  "courses.actions.listSubjects": module4.listSubjects,
  "courses.actions.listCourses": module4.listCourses,
  "courses.actions.createCourse": module4.createCourse,
  "courses.actions.updateCourse": module4.updateCourse,
  "courses.actions.archiveCourse": module4.archiveCourse,
  "courses.actions.setCourseTeachers": module4.setCourseTeachers,
  "courses.actions.createLecture": module4.createLecture,
  "courses.actions.cancelLecture": module4.cancelLecture,
  "customer-support.actions.listCustomerSupportTickets": module5.listCustomerSupportTickets,
  "customer-support.actions.respondToCustomerTicket": module5.respondToCustomerTicket,
  "customers.actions.listCustomers": module6.listCustomers,
  "dashboard.actions.getDashboardMetrics": module7.getDashboardMetrics,
  "facilities.actions.listFacilities": module8.listFacilities,
  "facilities.actions.listFacilitiesPage": module8.listFacilitiesPage,
  "facilities.actions.createFacility": module8.createFacility,
  "facilities.actions.updateFacility": module8.updateFacility,
  "facilities.actions.deactivateFacility": module8.deactivateFacility,
  "geocoding.actions.searchAddressAction": module9.searchAddressAction,
  "geocoding.actions.reverseGeocodeAction": module9.reverseGeocodeAction,
  "library-occupancy.actions.getLibraryOccupancy": module10.getLibraryOccupancy,
  "library-occupancy.actions.cancelLibraryBooking": module10.cancelLibraryBooking,
  "library-occupancy.actions.setLibrarySeatActive": module10.setLibrarySeatActive,
  "library-seat-types.actions.listLibrarySeatTypes": module11.listLibrarySeatTypes,
  "library-seat-types.actions.createLibrarySeatType": module11.createLibrarySeatType,
  "library-seat-types.actions.updateLibrarySeatType": module11.updateLibrarySeatType,
  "library-seat-types.actions.deleteLibrarySeatType": module11.deleteLibrarySeatType,
  "listing-changes.actions.listListingChanges": module12.listListingChanges,
  "listing-changes.actions.listListingRevisions": module12.listListingRevisions,
  "listing-changes.actions.submitListingRevision": module12.submitListingRevision,
  "listing-changes.actions.withdrawListingRevision": module12.withdrawListingRevision,
  "listing-changes.actions.reviseListingRevision": module12.reviseListingRevision,
  "listing-changes.actions.reopenListingRevisionForCorrection": module12.reopenListingRevisionForCorrection,
  "listing-changes.actions.reviewListingRevision": module12.reviewListingRevision,
  "listing-changes.actions.discardDraftChange": module12.discardDraftChange,
  "marketing.actions.previewMarketingAudience": module13.previewMarketingAudience,
  "marketing.actions.createMarketingCampaign": module13.createMarketingCampaign,
  "marketing.actions.cancelMarketingCampaign": module13.cancelMarketingCampaign,
  "member-approvals.actions.getMemberApprovals": module14.getMemberApprovals,
  "member-approvals.actions.setOutletApproval": module14.setOutletApproval,
  "member-approvals.actions.decideMemberApproval": module14.decideMemberApproval,
  "membership-activation.actions.reviewMembershipBooking": module15.reviewMembershipBooking,
  "membership-activation.actions.activateMembership": module15.activateMembership,
  "membership-activation.actions.listEmployeeConfirmations": module15.listEmployeeConfirmations,
  "membership-plans.actions.listMembershipPlans": module16.listMembershipPlans,
  "membership-plans.actions.createMembershipPlan": module16.createMembershipPlan,
  "membership-plans.actions.updateMembershipPlan": module16.updateMembershipPlan,
  "membership-plans.actions.archiveMembershipPlan": module16.archiveMembershipPlan,
  "menu.actions.listMenu": module17.listMenu,
  "menu.actions.createMenuCategory": module17.createMenuCategory,
  "menu.actions.deleteMenuCategory": module17.deleteMenuCategory,
  "menu.actions.createMenuItem": module17.createMenuItem,
  "menu.actions.updateMenuItem": module17.updateMenuItem,
  "menu.actions.deleteMenuItem": module17.deleteMenuItem,
  "notifications.actions.listPortalNotifications": module18.listPortalNotifications,
  "notifications.actions.markPortalNotificationRead": module18.markPortalNotificationRead,
  "page-data.actions.getRegistrationServices": module19.getRegistrationServices,
  "page-data.actions.getAccountOrganization": module19.getAccountOrganization,
  "page-data.actions.getPartnerServices": module19.getPartnerServices,
  "page-data.actions.getPartnerDetails": module19.getPartnerDetails,
  "page-data.actions.getVendorFacilities": module19.getVendorFacilities,
  "page-data.actions.getVendorPhotos": module19.getVendorPhotos,
  "page-data.actions.getMarketingPageData": module19.getMarketingPageData,
  "page-data.actions.getPromotionsPageData": module19.getPromotionsPageData,
  "page-data.actions.getHostedCheckout": module19.getHostedCheckout,
  "page-data.actions.getPartnerHistory": module19.getPartnerHistory,
  "page-data.actions.getAdminPaymentSettings": module19.getAdminPaymentSettings,
  "page-data.actions.getVendorProposalLabels": module19.getVendorProposalLabels,
  "partners.actions.listPartners": module20.listPartners,
  "partners.actions.getPartnerById": module20.getPartnerById,
  "partners.actions.listPartnerUsers": module20.listPartnerUsers,
  "partners.actions.listAllPartnerUsers": module20.listAllPartnerUsers,
  "partners.actions.createPartner": module20.createPartner,
  "partners.actions.updatePartner": module20.updatePartner,
  "partners.actions.setPartnerActive": module20.setPartnerActive,
  "partners.actions.createPartnerUser": module20.createPartnerUser,
  "partners.actions.setPartnerUserActive": module20.setPartnerUserActive,
  "partners.actions.updatePartnerUser": module20.updatePartnerUser,
  "partners.actions.setPartnerEmployeeOutlets": module20.setPartnerEmployeeOutlets,
  "partners.actions.reviewPartnerApplication": module20.reviewPartnerApplication,
  "payment-settings.actions.savePaymentSettings": module21.savePaymentSettings,
  "pending-payments.actions.listPendingPayments": module22.listPendingPayments,
  "promotions.actions.savePromotionalBanner": module23.savePromotionalBanner,
  "promotions.actions.deactivatePromotionalBanner": module23.deactivatePromotionalBanner,
  "reviews.actions.listReviews": module24.listReviews,
  "reviews.actions.replyToReview": module24.replyToReview,
  "reviews.actions.hideReview": module24.hideReview,
  "reviews.actions.deleteReview": module24.deleteReview,
  "reviews.actions.restoreReview": module24.restoreReview,
  "staff-attendance.actions.getMyAttendance": module25.getMyAttendance,
  "staff-attendance.actions.checkInStaff": module25.checkInStaff,
  "staff-attendance.actions.checkOutStaff": module25.checkOutStaff,
  "staff-attendance.actions.listStaffAttendance": module25.listStaffAttendance,
  "subscriptions.actions.listSubscriptions": module26.listSubscriptions,
  "subscriptions.actions.cancelSubscription": module26.cancelSubscription,
  "support.actions.listSupportTickets": module27.listSupportTickets,
  "support.actions.createSupportTicket": module27.createSupportTicket,
  "support.actions.resolveSupportTicket": module27.resolveSupportTicket,
  "teachers.actions.listTeachers": module28.listTeachers,
  "teachers.actions.createTeacher": module28.createTeacher,
  "teachers.actions.updateTeacher": module28.updateTeacher,
  "teachers.actions.deactivateTeacher": module28.deactivateTeacher,
  "trainers.actions.listTrainers": module29.listTrainers,
  "trainers.actions.listTrainerSpecializations": module29.listTrainerSpecializations,
  "trainers.actions.createTrainer": module29.createTrainer,
  "trainers.actions.updateTrainer": module29.updateTrainer,
  "trainers.actions.deactivateTrainer": module29.deactivateTrainer,
  "trainers.actions.setTrainerSpecializations": module29.setTrainerSpecializations,
  "trainers.actions.addTrainerPricing": module29.addTrainerPricing,
  "trainers.actions.deleteTrainerPricing": module29.deleteTrainerPricing,
  "trainers.actions.setTrainerAvailability": module29.setTrainerAvailability,
  "users.actions.createVendorAccount": module30.createVendorAccount,
  "users.actions.listUsers": module30.listUsers,
  "users.actions.getUserById": module30.getUserById,
  "users.actions.suspendUser": module30.suspendUser,
  "users.actions.activateUser": module30.activateUser,
  "vendor-categories.actions.listVendorCategories": module31.listVendorCategories,
  "vendor-categories.actions.listVendorCategoriesPage": module31.listVendorCategoriesPage,
  "vendor-categories.actions.createVendorCategory": module31.createVendorCategory,
  "vendor-categories.actions.updateVendorCategory": module31.updateVendorCategory,
  "vendor-categories.actions.deactivateVendorCategory": module31.deactivateVendorCategory,
  "vendor-facilities.actions.setVendorFacilities": module32.setVendorFacilities,
  "vendor-media.actions.uploadVendorMedia": module33.uploadVendorMedia,
  "vendor-media.actions.deleteVendorMedia": module33.deleteVendorMedia,
  "vendor-media.actions.setPrimaryVendorMedia": module33.setPrimaryVendorMedia,
  "vendor-schedule.actions.getVendorSchedule": module34.getVendorSchedule,
  "vendor-schedule.actions.updateVendorSchedule": module34.updateVendorSchedule,
  "vendor-verification.actions.uploadVerificationDocument": module35.uploadVerificationDocument,
  "vendor-verification.actions.reviewVerificationDocument": module35.reviewVerificationDocument,
  "vendor-verification.actions.getVerificationDocumentUrl": module35.getVerificationDocumentUrl,
  "vendors.actions.listVendors": module36.listVendors,
  "vendors.actions.listVendorsPage": module36.listVendorsPage,
  "vendors.actions.getVendorById": module36.getVendorById,
  "vendors.actions.createVendorDraft": module36.createVendorDraft,
  "vendors.actions.updateVendorProfile": module36.updateVendorProfile,
  "vendors.actions.updateVendorCapacity": module36.updateVendorCapacity,
  "vendors.actions.updateVendorAddress": module36.updateVendorAddress,
  "vendors.actions.submitVendorForReview": module36.submitVendorForReview,
  "vendors.actions.approveVendor": module36.approveVendor,
  "vendors.actions.rejectVendor": module36.rejectVendor,
  "vendors.actions.publishVendor": module36.publishVendor,
  "vendors.actions.suspendVendor": module36.suspendVendor,
  "vendors.actions.reviseRejectedVendor": module36.reviseRejectedVendor,
  "vendors.actions.requestListingReactivation": module36.requestListingReactivation,
  "vendors.actions.getListingReadiness": module36.getListingReadiness,
  "vendors.actions.reopenLegacyListing": module36.reopenLegacyListing,
  "workspace.actions.getWorkspaceSummary": module37.getWorkspaceSummary,
  "workspace.actions.getOwnerControlPanel": module37.getOwnerControlPanel,
  "workspace.actions.listWorkspaceAttendance": module37.listWorkspaceAttendance,
  "workspace.actions.listPaymentLedger": module37.listPaymentLedger,
  "workspace.actions.listPaymentListingOptions": module37.listPaymentListingOptions,
};
